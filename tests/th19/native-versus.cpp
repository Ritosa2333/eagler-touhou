#include "NativeHost.hpp"
#include "Versus.hpp"
#include <cstdio>
#include <deque>
#include <stdexcept>

using namespace th19::native;
extern "C" Word th19_room_title();
void check(bool ok, const char *error) {
    if (!ok)
        throw std::runtime_error(error);
}
template <class F> void rejects(F test, const char *error) {
    try {
        test();
    } catch (const std::exception &) {
        return;
    }
    throw std::runtime_error(error);
}
constexpr Word frames = 600;
struct Run {
    std::vector<Packet> stream, recording;
    std::vector<Packet> sums;
    Word repairs = 0;
};
Run exercise(Match config, Word seat, bool late) {
    check(th19_room_title(), "failed to reset title");
    std::deque<Packet> sent, waiting;
    Run result;
    Versus room(
        config, seat, [&](const Packet &p) { sent.push_back(p); },
        [&](const Packet &p) { result.stream.push_back(p); },
        [&](const Packet &p) { result.recording.push_back(p); });
    room.step({}, false);
    check(sent.size() == 1 && sent.front()[5] == 1, "hello not sent");
    auto bad = sent.front();
    bad[7] = '!';
    rejects([&] { room.receive(bad); }, "different settings accepted");
    room.receive(sent.front());
    sent.clear();
    for (Word t = 0; room.phase() != Versus::Phase::Battle && t < 250; ++t) {
        room.step({t == 34 ? 1u : 0u}, t == 32);
        while (!sent.empty()) {
            check(sent.front()[5] != 3, "combat input before ready");
            room.receive(sent.front());
            sent.pop_front();
        }
    }
    check(room.phase() == Versus::Phase::Battle, "selection never reached the match");
    check(!room.confirmed() && result.stream.size() == (seat ? 0 : 1), "selection leaked into gameplay");
    for (Word tick = 0; room.confirmed() < frames && tick < frames + 160; ++tick) {
        const bool change = tick == 130 || tick == 131;
        room.step({1u | (change ? 128u : 0u)}, tick % 60 == 0);
        check(!room.stats().frames || room.stats().frames <= room.confirmed(),
              "predicted frame reached the room scoreboard");
        while (!sent.empty()) {
            auto packet = std::move(sent.front());
            sent.pop_front();
            check(packet[5] == 3 || packet[5] == 4, "wrong gameplay packet");
            if (packet[5] == 4) {
                result.sums.push_back(packet);
                room.receive(packet);
                continue;
            }
            if (!tick) {
                check(packet.size() == 21 && packet[6] == config.delay, "bad input delay");
                if (late) {
                    // Frame 300 is valid under T19N. Storing it directly in
                    // the 256-frame ring would alias the earlier frame 44.
                    auto future = packet;
                    future[6] = 300 & 255;
                    future[7] = 300 >> 8;
                    room.receive(future);
                    future[10] ^= 1;
                    rejects([&] { room.receive(future); }, "conflicting future input accepted");
                }
                auto invalid = packet;
                invalid[12] = 2;
                rejects([&] { room.receive(invalid); }, "invalid direct input accepted");
            }
            if (late && tick >= 130 && tick < 135) {
                waiting.push_back(packet);
                continue;
            }
            if (!waiting.empty()) {
                check(room.confirmed() <= 130 + config.delay, "predicted frame was published");
                while (!waiting.empty()) {
                    room.receive(waiting.front());
                    waiting.pop_front();
                }
            }
            room.receive(packet);
            if (!tick) {
                packet[10] ^= 1;
                rejects([&] { room.receive(packet); }, "conflicting duplicate accepted");
            }
        }
    }
    check(room.confirmed() == frames && result.sums.size() == frames / 120, "missing confirmed hash packets");
    check(room.stats().frames == frames && room.stats().winner == -1,
          "missing confirmed progress or unexpected winner");
    result.repairs = room.repairs();
    return result;
}
int main(int argc, char **argv) try {
    Session game;
    check(game.open(argc, argv, 51), "TH19 open failed");
    Match config;
    config.characters = {0, 1};
    config.seed = 123456;
    config.build = std::string(64, 'a');
    config.delay = 2;
    const auto normal = exercise(config, 0, false);
    const auto repaired = exercise(config, 0, true);
    check(repaired.repairs && repaired.stream == normal.stream,
          "repaired recording differs from confirmed run");
    check(repaired.stream.size() == frames + 1, "expected begin and all confirmed frames");
    const auto other = exercise(config, 1, true);
    check(normal.recording == normal.stream && repaired.recording == normal.stream &&
              other.recording == normal.stream,
          "one seat lost confirmed inputs or kept a prediction in its local recording");
    check(other.stream.empty() && other.sums == normal.sums,
          "other seat changed the result or published twice");
    check(th19_room_title(), "failed to reset title for observer");
    {
        Observer observer(config);
        rejects([&] { observer.receive(normal.stream.at(1)); }, "spectator accepted frame before header");
        observer.receive(normal.stream.at(0));
        rejects([&] { observer.receive(normal.stream.at(0)); }, "spectator accepted duplicate header");
        rejects([&] { observer.receive(normal.stream.at(2)); }, "spectator accepted a gap");
        for (std::size_t i = 1; i < normal.stream.size(); ++i)
            observer.receive(normal.stream[i]);
        while (observer.frame() < observer.received())
            check(observer.step(false), "observer stopped early");
        check(observer.frame() == frames, "incomplete spectator replay");
    }
    config.rollback = false;
    const auto lockstep = exercise(config, 0, true);
    check(!lockstep.repairs && lockstep.sums == normal.sums, "delayed lockstep diverged");
    std::printf("TH19 two seats + observer, %u inputs, %u repair, identical hashes every 120 frames\n",
                frames, repaired.repairs);
    return 0;
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
