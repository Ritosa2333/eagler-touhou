#pragma once
#include "world.hpp"

void installPracticeHosts(const std::string& home, unsigned stage, int charge) {
    th128::ecl::Program program;
    std::string parseError;
    const auto raw = read(home + "/" + kStageEclNames[stage]);
    check(program.load(raw.data(), raw.size(), parseError), parseError);
    const auto& banks = program.resource().animationIncludes;
    check(banks.size() == 3, "expected the three ordinary stage ANM banks");
    for (unsigned index = 0; index < banks.size(); ++index) {
        const auto b = read(home + "/" + banks[index]);
        check(th128_world_load_enemy_anm(int(index + 1), b.data(), unsigned(b.size())) == 1, th128_world_error());
    }
    const auto profile = read(home + "/bullet-profile-8.bin"), bullet = read(home + "/bullet.anm"),
               text = read(home + "/text.anm"), player = read(home + "/pl00.anm"),
               shot = read(home + "/pl00a.sht"), front = read(home + "/front.anm"),
               font = read(home + "/ascii.anm"), card = read(home + "/card.anm"), boss = read(home + "/" + banks[2]);
    const std::array<unsigned, th128::shotenemy::DamageSourceCount> flags{};
    check(th128_world_enable_geometry526(text.data(), unsigned(text.size())) == 1, th128_world_error());
    check(th128_world_enable_bullets(profile.data(), unsigned(profile.size()), bullet.data(), unsigned(bullet.size()),
          0, 400) == 1, th128_world_error());
    check(th128_world_enable_bullet_updates(shot.data(), unsigned(shot.size())) == 1, th128_world_error());
    check(th128_world_enable_graze(0, 6789, 0) == 1, th128_world_error());
    check(th128_world_enable_player_context(player.data(), unsigned(player.size()), 1, 0, 0, 0, 0, 0, 0, 0, charge) == 1,
          th128_world_error());
    check(th128_world_enable_player_motion(0, 51200) == 1, th128_world_error());
    check(th128_world_enable_player_shots(shot.data(), unsigned(shot.size()), player.data(), unsigned(player.size()),
          flags.data(), unsigned(flags.size()), 800, 1, 0, 0, 0, 0) == 1, th128_world_error());
    check(th128_world_enable_shot_hits(54321, 0, 0, 0, 0) == 1, th128_world_error());
    check(th128_world_enable_rapid_shot(-1) == 1 && th128_world_enable_player_death(-1) == 1, th128_world_error());
    check(th128_world_enable_perfect_hud(front.data(), unsigned(front.size())) == 1, th128_world_error());
    check(th128_world_load_score_font(font.data(), unsigned(font.size())) == 1, th128_world_error());
    check(th128_world_enable_spells(bullet.data(), unsigned(bullet.size()), boss.data(), unsigned(boss.size()),
          text.data(), unsigned(text.size()), font.data(), unsigned(font.size()), card.data(), unsigned(card.size()),
          player.data(), unsigned(player.size())) == 1, th128_world_error());
    const std::array<unsigned, 8> targets{};
    check(th128_world_enable_player_respawn(1, 0, targets.data(), 8) == 1, th128_world_error());
    const auto ice = read(home + "/ice.anm"), masks = read(home + "/ice-masks.bin");
    check(th128_world_enable_z_fire(ice.data(), unsigned(ice.size()), masks.data(), unsigned(masks.size())) == 1,
          th128_world_error());
    check(perfectConfigured && playerFireConfigured && debugRunTainted && !normalRecord && !normalReplay,
          "practice must have its own live player and fire hosts");
}

void installBulletProfiles(const std::string& home) {
    std::ifstream profiles(home + "/profiles.txt");
    int type = 0;
    check(profiles.good(), "missing exported bullet profiles");
    while (profiles >> type) {
        const auto bytes = read(home + "/profile-" + std::to_string(type) + ".bin");
        check(th128_world_add_bullet_profile(type, bytes.data(), unsigned(bytes.size())) == 1, th128_world_error());
    }
}

void startBossPractice(const std::string& home, unsigned section = 10302, int charge = 10000) {
    fresh(home);
    const unsigned stage = section == 5 ? 1 : 3;
    const std::array<std::int32_t, 11> params{1, int(stage - 1), int(section), 0, 0, 1, 123456789, 54321, charge, 6789, 800};
    check(th128_world_prepare_thprac128(params.data(), sizeof(params)) == 1, th128_world_error());
    check(start(kStageEclNames[stage], 1), th128_world_error());
    installPracticeHosts(home, stage, charge);
}
