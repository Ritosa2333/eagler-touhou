#pragma once
constexpr uint32_t st3PostMaple = 0x67b0;
constexpr uint32_t st6PostMaple = 0x4bdc;

void patch_section(PracticeEditor& ecl, int section, int phase, bool dialogue, int difficulty)
    {
        auto st4_boss = [&]() {
            jump(ecl, 0x8554, 0x8678, 60);
            ecl << std::pair{0x8694, 0};
            ecl << std::pair{0x3be0, 144.0f} << std::pair(0x3be4, -16.0f)
                << std::pair(0x3c24, -144.0f) << std::pair(0x3c28, -16.0f);
            ecl.file(3);
            ecl << std::pair{0x498, 60} << std::pair{0x4e4, 61};
        };

        constexpr uint32_t st6BossCreateCall = 0x4e20;
        constexpr uint32_t st6bsPrePushSpellID = 0x4c0;
        constexpr uint32_t st6bsPostNotSpellPracCheck = 0x5a8;
        constexpr uint32_t st6bsSpellHealthVal = 0x5a8 + 0x10;
        constexpr uint32_t st6bsSpellSubCallOrd = 0x5bc + 0x1c;
        constexpr uint32_t st6bsMovePosX = 0x3b0 + 0x18;
        constexpr uint32_t st6bsMovePosY = 0x3b0 + 0x1c;
        constexpr uint32_t st6bsMoveLimitOp = 0x41c + 0x4;
        constexpr uint32_t st6bsHurtboxVal = 0x358 + 0x10;

        switch (section) {
        case 1:
            jump(ecl, 0x8a70, 0x8c50, 60);
            break;
        case 2:
            if (dialogue)
                jump(ecl, 0x8a70, 0x8cdc, 60);
            else
                jump(ecl, 0x8a70, 0x8d04, 60);
            break;
        case 3:
            jump(ecl, 0x8a70, 0x8d04, 60);
            ecl.file(2);
            jump(ecl, 0x35c, 0x444, 0);
            ecl << std::pair{0x454, 1500};
            ecl << std::pair{0x474, (int8_t)0x31};
            break;
        case 4:
            jump(ecl, 0x8a70, 0x8d04, 60);
            ecl.file(2);
            ecl << std::pair{0x7f8, (int8_t)0x32};
            jump(ecl, 0x1110, 0x11b0, 0);
            ecl << std::pair{0x101c, (int16_t)0} << std::pair{0x11b4, (int16_t)0};
            ecl << std::pair{0x11fc, 0} << std::pair{0x10ac, 0};
            break;
        case 5:
            jump(ecl, 0x8a70, 0x8d04, 60);
            ecl.file(2);
            jump(ecl, 0x35c, 0x444, 0);
            ecl << std::pair{0x454, 1500};
            ecl << std::pair{0x474, (int8_t)0x32};
            ecl.seek(0x2dc);
            ecl << 0.0f << 128.0f << 280.0f << 192.0f;
            break;
        case 6:
            jump(ecl, 0x8a70, 0x8d04, 60);
            ecl.file(2);
            switch(phase) {
            case 0:
            default:
                break;
            case 1:
                ecl << std::pair { 0x4530, 30 };
                ecl << std::pair { 0x4534, 30 };
                ecl << std::pair { 0x4538, 20 };
                ecl << std::pair { 0x453C, 10 };
                break;
            case 2:
                ecl << std::pair { 0x4530, 20 };
                ecl << std::pair { 0x4534, 20 };
                ecl << std::pair { 0x4538, 15 };
                ecl << std::pair { 0x453C, 7 };
                break;
            case 3:
                ecl << std::pair { 0x4530, 15 };
                ecl << std::pair { 0x4534, 15 };
                ecl << std::pair { 0x4538, 10 };
                ecl << std::pair { 0x453C, 5 };
                break;
            }
            jump(ecl, 0x35c, 0x444, 0);
            ecl << std::pair{0x454, 2500};
            ecl << std::pair{0x474, (int8_t)0x33};
            ecl.seek(0x2dc);
            ecl << 0.0f << 128.0f << 280.0f << 256.0f;
            break;
        case 7:
            jump(ecl, 0x8a70, 0x8d04, 60);
            ecl.file(2);
            jump(ecl, 0x35c, 0x444, 0);
            ecl << std::pair{0x454, 2500};
            ecl << std::pair{0x474, (int8_t)0x34};
            break;
        case 8:
            jump(ecl, 0x7718, 0x79cc, 60);
            break;
        case 9:
            jump(ecl, 0x7718, 0x79cc, 60);
            ecl.file(2);
            jump(ecl, 0x3b0, 0x498, 0);
            break;
        case 10:
            if (dialogue)
                jump(ecl, 0x7718, 0x7a34, 60);
            else
                jump(ecl, 0x7718, 0x7a5c, 60);
            break;
        case 11:
            jump(ecl, 0x7718, 0x7a5c, 60);
            ecl.file(3);
            jump(ecl, 0x374, 0x45c, 0);
            ecl << std::pair{0x46c, 2700};
            ecl << std::pair{0x48c, (int8_t)0x31};
            break;
        case 12:
            jump(ecl, 0x7718, 0x7a5c, 60);
            ecl.file(3);
            ecl << std::pair{0x72c, (int8_t)0x32};
            jump(ecl, 0x12d4, 0x1374, 0);
            ecl << std::pair{0x11f4, (int16_t)0} << std::pair{0x1378, (int16_t)0};
            ecl << std::pair{0x13c0, 0} << std::pair{0x1270, 0};
            break;
        case 13:
            jump(ecl, 0x7718, 0x7a5c, 60);
            ecl.file(3);
            jump(ecl, 0x374, 0x45c, 0);
            ecl << std::pair{0x46c, 2200};
            ecl << std::pair{0x48c, (int8_t)0x32};
            break;
        case 14:
            jump(ecl, 0x7718, 0x7a5c, 60);
            ecl.file(3);
            jump(ecl, 0x374, 0x45c, 0);
            ecl << std::pair{0x46c, 2500};
            ecl << std::pair{0x48c, (int8_t)0x33};
            break;
        case 15:
            jump(ecl, st3PostMaple, 0x6a64, 60);
            if (!dialogue)
                jump(ecl, 0x2a9c, 0x2ac0, 10);
            break;
        case 16:
            jump(ecl, st3PostMaple, 0x6a64, 60);
            jump(ecl, 0x2a9c, 0x2ac0, 10);
            ecl.file(2);
            ecl << std::pair { 0x4bd, (int8_t)0x32 };
            jump(ecl, 0x11f8, 0x1280, 0);
            ecl << std::pair { 0x1134, (int16_t)0 } << std::pair { 0x1284, (int16_t)0 };
            ecl << std::pair { 0x12cc, 0 } << std::pair { 0x1194, 0 };
            break;
        case 17:
            jump(ecl, st3PostMaple, 0x6a64, 60);
            jump(ecl, 0x2a9c, 0x2ac0, 10);
            ecl.file(2);
            jump(ecl, 0x388, 0x470, 0);
            break;
        case 18:
            if (dialogue)
                jump(ecl, st3PostMaple, 0x6ae0, 60);
            else
                jump(ecl, st3PostMaple, 0x6b08, 60);
            break;
        case 19:
            jump(ecl, st3PostMaple, 0x6b08, 60);
            ecl.file(3);
            jump(ecl, 0x3f0, 0x4d8, 0);
            ecl << std::pair { 0x4e8, 2200 };
            ecl << std::pair { 0x508, (int8_t)0x31 };
            break;
        case 20:
            jump(ecl, st3PostMaple, 0x6b08, 60);
            ecl.file(3);
            ecl << std::pair { 0x7a8, (int8_t)0x32 };
            jump(ecl, 0x1460, 0x1500, 0);
            ecl << std::pair { 0x1360, (int16_t)0 } << std::pair { 0x1504, (int16_t)0 };
            ecl << std::pair { 0x154c, 20 } << std::pair { 0x13fc, 0 };
            ecl << std::pair { 0x1374, (int16_t)0 } << std::pair { 0x350, (int16_t)0 };
            ecl << std::pair { 0x2f8, 0.0f } << std::pair { 0x2fc, 96.0f };
            break;
        case 21:
            jump(ecl, st3PostMaple, 0x6b08, 60);
            ecl.file(3);
            jump(ecl, 0x3f0, 0x4d8, 0);
            ecl << std::pair { 0x4e8, 2600 };
            ecl << std::pair { 0x508, (int8_t)0x32 };
            break;
        case 22:
            jump(ecl, st3PostMaple, 0x6b08, 60);
            ecl.file(3);
            ecl << std::pair { 0x7a8, (int8_t)0x33 };
            jump(ecl, 0x210c, 0x21ac, 0);
            ecl << std::pair { 0x202c, (int16_t)0 } << std::pair { 0x21b0, (int16_t)0 };
            ecl << std::pair { 0x21f8, 20 } << std::pair { 0x20a8, 0 };
            break;
        case 23:
            jump(ecl, st3PostMaple, 0x6b08, 60);
            ecl.file(3);
            jump(ecl, 0x3f0, 0x4d8, 0);
            ecl << std::pair { 0x4e8, 2800 };
            ecl << std::pair { 0x508, (int8_t)0x33 };
            break;
        case 24:
            jump(ecl, 0x8554, 0x8848, 60);
            break;
        case 25:
            jump(ecl, 0x8554, 0x8848, 60);
            ecl.file(2);
            jump(ecl, 0xbf0, 0xcd8, 0);
            break;
        case 26:
            if (dialogue)
                jump(ecl, 0x8554, 0x889c, 60);
            else
                st4_boss();
            break;
        case 27:
            st4_boss();
            jump(ecl, 0x5ac, 0x694, 1);
            ecl << std::pair{0x6a4, 1700};
            ecl << std::pair{0x6c4, (int8_t)0x31};
            jump(ecl, 0x4a04, 0x4a6c, 0);
            ecl.seek(0x518);
            ecl << 0.0f << 160.0f << 280.0f << 64.0f;
            break;
        case 28:
            st4_boss();


            ecl << std::pair{0x964, (int8_t)0x32};
            jump(ecl, 0x11f0, 0x1290, 0);
            ecl << std::pair{0x10f0, (int16_t)0} << std::pair{0x1294, (int16_t)0};
            ecl << std::pair{0x12dc, 20} << std::pair{0x118c, 0};
            ecl << std::pair{0x1104, (int16_t)0} << std::pair{0x50c, (int16_t)0};
            ecl << std::pair{0x4a4, 0.0f} << std::pair{0x4a8, 96.0f};


            ecl << std::pair{0x4924, 0.0f} << std::pair{0x4928, 260.0f} << std::pair{0x497c, (int16_t)0};
            jump(ecl, 0x4a04, 0x4a6c, 0);
            ecl << std::pair{0x51ec, 70};
            break;
        case 29:
            st4_boss();
            jump(ecl, 0x5ac, 0x694, 1);
            ecl << std::pair{0x6a4, 1700};
            ecl << std::pair{0x6c4, (int8_t)0x32};
            jump(ecl, 0x4a04, 0x4a6c, 0);
            break;
        case 30:
            st4_boss();


            ecl << std::pair{0x964, (int8_t)0x33};
            jump(ecl, 0x1a94, 0x1b34, 0);
            ecl << std::pair{0x1994, (int16_t)0} << std::pair{0x1b38, (int16_t)0};
            ecl << std::pair{0x1b80, 20} << std::pair{0x1a30, 0};
            ecl << std::pair{0x19a8, (int16_t)0} << std::pair{0x50c, (int16_t)0};
            ecl << std::pair{0x4a4, 0.0f} << std::pair{0x4a8, 96.0f};


            ecl << std::pair{0x4924, 0.0f} << std::pair{0x4928, 160.0f} << std::pair{0x497c, (int16_t)0};
            jump(ecl, 0x4a04, 0x4a6c, 0);
            ecl << std::pair{0x5a14, (int16_t)0};
            ecl << std::pair{0x5a40, 70};
            break;
        case 31:
            st4_boss();
            jump(ecl, 0x5ac, 0x694, 1);
            ecl << std::pair{0x6a4, 2200};
            ecl << std::pair{0x6c4, (int8_t)0x33};
            jump(ecl, 0x4a04, 0x4a6c, 0);
            break;
        case 32:
            jump(ecl, 0x60e4, 0x6438, 60);
            break;
        case 33:
            jump(ecl, 0x60e4, 0x6438, 60);
            ecl.file(2);
            jump(ecl, 0x3fc, 0x4e4, 0);
            break;
        case 34:
            if (dialogue)
                jump(ecl, 0x60e4, 0x648c, 60);
            else
                jump(ecl, 0x60e4, 0x64b4, 60);
            break;
        case 35:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            jump(ecl, 0x380, 0x468, 0);
            ecl << std::pair{0x478, 2100};
            ecl << std::pair{0x498, (int8_t)0x31};
            break;
        case 36:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            ecl << std::pair{0x81c, (int8_t)0x32};
            jump(ecl, 0x1278, 0x1318, 0);
            ecl << std::pair{0x1178, (int16_t)0} << std::pair{0x131c, (int16_t)0};
            ecl << std::pair{0x1364, 0} << std::pair{0x1214, 0};
            ecl << std::pair{0x118c, (int16_t)0} << std::pair{0x2e0, (int16_t)0};
            ecl << std::pair{0x288, 0.0f} << std::pair{0x28c, 128.0f};
            break;
        case 37:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            jump(ecl, 0x380, 0x468, 0);
            ecl << std::pair{0x478, 2500};
            ecl << std::pair{0x498, (int8_t)0x32};
            ecl.seek(0x2ec);
            ecl << 0.0f << 128.0f << 280.0f << 32.0f;
            break;
        case 38:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            ecl << std::pair{0x81c, (int8_t)0x33};
            jump(ecl, 0x1e14, 0x1ecc, 0);
            ecl << std::pair{0x1d14, (int16_t)0} << std::pair{0x1ed0, (int16_t)0};
            ecl << std::pair{0x1f18, 0} << std::pair{0x1db0, 0};
            ecl << std::pair{0x1d28, (int16_t)0} << std::pair{0x2e0, (int16_t)0};
            ecl << std::pair{0x288, 0.0f} << std::pair{0x28c, 128.0f};
            break;
        case 39:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            jump(ecl, 0x380, 0x468, 0);
            ecl << std::pair{0x478, 2300};
            ecl << std::pair{0x498, (int8_t)0x33};
            break;
        case 40:
            jump(ecl, 0x60e4, 0x64b4, 60);
            ecl.file(3);
            jump(ecl, 0x380, 0x468, 0);
            ecl << std::pair{0x478, 4500};
            ecl << std::pair{0x498, (int8_t)0x34};
            break;
        case 41:
            if (dialogue)
                jump(ecl, st6PostMaple, 0x4df8, 60);
            else
                jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            break;
        case 42:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 2300 };
            ecl << std::pair { st6bsSpellSubCallOrd, (int8_t)0x31 };
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;
        case 43:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            ecl << std::pair { 0xc50, (int8_t)0x32 };
            jump(ecl, 0x14bc, 0x155c, 0);
            ecl << std::pair { 0x13bc, (int16_t)0 } << std::pair { 0x1560, (int16_t)0 };
            ecl << std::pair { 0x15a8, 0 } << std::pair { 0x1458, 0 };
            ecl << std::pair { 0x13d0, (int16_t)0 } << std::pair { st6bsMoveLimitOp, (int16_t)0 };
            ecl << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 128.0f };
            break;
        case 44:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 2500 };
            ecl << std::pair { st6bsSpellSubCallOrd, (int8_t)0x32 };
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;
        case 45:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            ecl << std::pair { 0xc50, (int8_t)0x33 };
            jump(ecl, 0x1ec0, 0x1f74, 0);
            ecl << std::pair { 0x1dc0, (int16_t)0 } << std::pair { 0x1f78, (int16_t)0 };
            ecl << std::pair { 0x1fc0, 0 } << std::pair { 0x1e5c, 60 };
            ecl << std::pair { 0x1dd4, (int16_t)0 } << std::pair { st6bsMoveLimitOp, (int16_t)0 };
            ecl << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 128.0f };
            break;
        case 46:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 3100 };
            ecl << std::pair { st6bsSpellSubCallOrd, (int8_t)0x33 };
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;
        case 47:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            ecl << std::pair { 0xc50, (int8_t)0x34 };
            jump(ecl, 0x29d8, 0x2a78, 0);
            ecl << std::pair { 0x27f0, (int16_t)0 } << std::pair { 0x2a7c, (int16_t)0 };
            ecl << std::pair { 0x2ac4, 0 } << std::pair { 0x2974, 0 };
            ecl << std::pair { 0x2814, (int16_t)0 } << std::pair { st6bsMoveLimitOp, (int16_t)0 };
            ecl << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 160.0f };
            break;
        case 48:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 2800 };
            ecl << std::pair { st6bsSpellSubCallOrd, (int8_t)0x34 };
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;
        case 49:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, 0x9ec, 0);
            ecl << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 128.0f };
            ecl.seek(0x42c);
            ecl << 0.0f << 128.0f << 280.0f << 64.0f;
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;
        case 50:
            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);
            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 4000 };
            ecl << std::pair { st6bsSpellSubCallOrd, (int8_t)0x36 };
            ecl << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 128.0f };
            ecl.seek(0x42c);
            ecl << 0.0f << 128.0f << 280.0f << 64.0f;
            ecl.seek(st6bsHurtboxVal);
            ecl << 48.0f << 48.0f;
            break;

        case 51: {
            constexpr uint32_t st6bsSpell7SetupPhase1 = 0xc430;
            constexpr uint32_t st6bsSpell7SetupPhase2 = 0xc998;

            jump(ecl, st6PostMaple, st6BossCreateCall, 60);
            ecl.file(2);

            jump(ecl, st6bsPrePushSpellID, st6bsPostNotSpellPracCheck, 0);
            ecl << std::pair { st6bsSpellHealthVal, 6800 }
                << std::pair { st6bsSpellSubCallOrd, (int8_t)0x37 }
                << std::pair { st6bsMovePosX, 0.0f } << std::pair { st6bsMovePosY, 200.0f }
                << std::pair { st6bsMoveLimitOp, (int16_t)0 }
                << std::pair { st6bsHurtboxVal, 48.0f } << std::pair { st6bsHurtboxVal + 0x4, 48.0f };

            switch (phase) {
            case 1: {
                ecl << std::pair { st6bsSpellHealthVal, 1650 };
                jump(ecl, st6bsSpell7SetupPhase1, st6bsSpell7SetupPhase2, 0);
                break;
            }

            case 2: {

                if (difficulty == 3)
                {
                    ecl << std::pair { st6bsSpellHealthVal, 2800 };
                    break;
                } else {
                    constexpr uint32_t st6bsSpell7LifeMarkerOp = 0xbee0 + 0x4;
                    constexpr uint32_t st6bsSpell7Phase2TimeCheckS1 = 0xcd34 + 0x10;
                    constexpr uint32_t st6bsSpell7Phase2TimeCheckS2 = 0xcd6c + 0x10;

                    jump(ecl, st6bsSpell7SetupPhase1, st6bsSpell7SetupPhase2, 0);
                    ecl << std::pair { st6bsSpell7LifeMarkerOp, (int16_t)0 }
                        << std::pair { st6bsSpell7Phase2TimeCheckS1, 0 }
                        << std::pair { st6bsSpell7Phase2TimeCheckS2, 0 };
                }
                break;
            }

            default:
                break;
            }
            break;
        }
        case 52:
            jump(ecl, 0x4b98, 0x4e60, 60);
            if (!dialogue)
                jump(ecl, 0x3460, 0x3484, 10);
            break;
        case 53:
            jump(ecl, 0x4b98, 0x4e60, 60);
            jump(ecl, 0x3460, 0x3484, 10);
            ecl.file(2);
            jump(ecl, 0x394, 0x4e8, 0);
            break;
        case 54:
            jump(ecl, 0x4b98, 0x4e60, 60);
            jump(ecl, 0x3460, 0x3484, 10);
            ecl.file(2);
            jump(ecl, 0x394, 0x59c, 0);
            break;
        case 55:
            if (dialogue)
                jump(ecl, 0x4b98, 0x4ec8, 60);
            else
                jump(ecl, 0x4b98, 0x4ef0, 60);
            break;
        case 56:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0x810, 0);
            break;
        case 57:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x32};
            jump(ecl, 0x1c5c, 0x1cfc, 0);
            ecl << std::pair{0x1b5c, (int16_t)0} << std::pair{0x1d00, (int16_t)0};
            ecl << std::pair{0x1d48, 0} << std::pair{0x1bf8, 0};
            ecl << std::pair{0x1b70, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 58:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0x8c4, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 59:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x33};
            jump(ecl, 0x24f8, 0x2598, 0);
            ecl << std::pair{0x23f8, (int16_t)0} << std::pair{0x259c, (int16_t)0};
            ecl << std::pair{0x25e4, 0} << std::pair{0x2494, 0};
            ecl << std::pair{0x23f8, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 60:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0x978, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 61:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x34};
            jump(ecl, 0x2da8, 0x2e48, 0);
            ecl << std::pair{0x2ca8, (int16_t)0} << std::pair{0x2e4c, (int16_t)0};
            ecl << std::pair{0x2e94, 0} << std::pair{0x2d44, 0};
            ecl << std::pair{0x2cbc, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 62:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xa2c, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 63:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x35};
            jump(ecl, 0x3618, 0x36b8, 0);
            ecl << std::pair{0x3518, (int16_t)0} << std::pair{0x36bc, (int16_t)0};
            ecl << std::pair{0x3704, 0} << std::pair{0x35b4, 0};
            ecl << std::pair{0x352c, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 64:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xae0, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 65:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x36};
            jump(ecl, 0x3ec8, 0x3f7c, 0);
            ecl << std::pair{0x3dc8, (int16_t)0} << std::pair{0x3f80, (int16_t)0};
            ecl << std::pair{0x3fc8, 0} << std::pair{0x3e64, 0};
            ecl << std::pair{0x3ddc, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 66:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xb94, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 67:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x37};
            jump(ecl, 0x49d8, 0x4a78, 0);
            ecl << std::pair{0x48d8, (int16_t)0} << std::pair{0x4a7c, (int16_t)0};
            ecl << std::pair{0x4ac4, 0} << std::pair{0x4974, 0};
            ecl << std::pair{0x48ec, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 68:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xcb0, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 69:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            ecl << std::pair{0xf60, (int8_t)0x38};
            jump(ecl, 0x54d4, 0x5574, 0);
            ecl << std::pair{0x53d4, (int16_t)0} << std::pair{0x5578, (int16_t)0};
            ecl << std::pair{0x55c0, 0} << std::pair{0x5470, 0};
            ecl << std::pair{0x53e8, (int16_t)0} << std::pair{0x6d0, (int16_t)0};
            ecl << std::pair{0x678, 0.0f} << std::pair{0x67c, 128.0f};
            break;
        case 70:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xd64, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 71:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xe18, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;
            break;
        case 72:
            jump(ecl, 0x4b98, 0x4ef0, 60);
            ecl.file(3);
            jump(ecl, 0x770, 0xefc, 0);
            ecl.seek(0x618);
            ecl << 48.0f << 48.0f;

            if (phase == 1) {
                jump(ecl, 0x6a3c, 0x6ab0, 120);
            }
            break;
        default:
            break;
        }
    }
