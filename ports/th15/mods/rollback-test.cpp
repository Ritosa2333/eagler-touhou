// Real battle owners and snapshot codec, no SDL or network processes.
#include "battle-digest.hpp"

static void replay_members(RetailAssets& assets, unsigned count, bool challenge) {
    World world(assets, count, count - 1, {0, 1, 3}, challenge);
    auto& b = *world.battle;
    for (unsigned i = 0; i < count; ++i) {
        auto& p = *b.pilots[i];
        auto& life = p.player->life;
        require(&p.session == (i ? &p.owned_session : &b.session), "wrong session owner");
        require(life.presentation_seat == i + 1 && life.base_bombs == (challenge ? 0 : 2), "pilot defaults");
        p.session.challenge_misses = i == 2 ? 0xffffffffu : 10 + i;
        p.session.keep_bullets_on_miss = challenge && i == 1;
        life.base_bombs = 4 + i;
    }
    BattleFrameState frame;
    require(frame.capture(b), frame.error);
    auto before = digest(world);
    auto restore = [&] {
        require(frame.restore(b), frame.error);
        for (unsigned i = 0; i < count; ++i) {
            auto& p = *b.pilots[i];
            auto& life = p.player->life;
            require(life.base_bombs == int(4 + i), "base_bombs missing from snapshot");
            require(life.presentation_seat == i + 1, "seat drift");
            require(p.session.challenge_misses == (i == 2 ? 0xffffffffu : 10 + i), "challenge counter drift");
            require(p.session.challenge == challenge && p.session.keep_bullets_on_miss == (challenge && i == 1),
                    "session flags drift");
        }
        require(digest(world) == before, "restored world digest differs");
    };
    auto death = [&] {
        for (unsigned i = 0; i < count; ++i) {
            auto& p = *b.pilots[i];
            const int lives = p.session.extra_lives;
            auto& life = p.player->life;
            require(life.commit_death(), life.error);
            require(p.session.extra_lives == lives - !challenge, "wrong guarded stock");
            require(p.session.challenge_misses == (i == 2 ? 0xffffffffu : 10 + i + challenge), "wrong challenge increment");
        }
    };
    auto step = [&](unsigned frame) {
        world.step(input(frame));
        return digest(world);
    };
    death();
    std::array<decltype(step(0)), 12> expected{};
    for (unsigned i = 0; i < expected.size(); ++i) {
        expected[i] = step(i);
    }
    restore();
    for (unsigned i = 0; i < count; ++i) {
        auto& p = *b.pilots[i];
        auto& s = p.session;
        s.bombs = 2;
        b.bomb_enemies.available = true;
        auto permitted = p.bomb->allowed();
        auto started = p.bomb->begin();
        require(permitted == !challenge && started == !challenge, "challenge decision or fallthrough");
        require(s.bombs == (challenge ? 2 : 1) && s.bomb_state == int(!challenge), "unexpected bomb side effect");
        s.challenge = !s.challenge;
        s.keep_bullets_on_miss = !s.keep_bullets_on_miss;
        s.challenge_misses = 99;
        p.player->life.base_bombs = 42;
    }
    restore();
    death();
    for (unsigned i = 0; i < expected.size(); ++i) {
        require(step(i) == expected[i], "member resimulation mismatch at " + std::to_string(i));
    }
    restore();
    auto& life = b.pilots[count - 1]->player->life;
    life.presentation_seat = 77;
    require(frame.restore(b), frame.error);
    require(life.presentation_seat == 77, "display state rewound");
    life.presentation_seat = count;
    frame.discard();
    require(!frame.restore(b), "discarded frame restored");
    std::printf("PASS seats=%u challenge=%d replayed=12\n", count, challenge);
}

int main(int argc, char** argv) {
    require(argc == 2, "pass th15.dat");
    RetailAssets assets(argv[1]);
    for (unsigned seats : {2u, 3u})
        for (bool challenge : {false, true}) replay_members(assets, seats, challenge);
}
