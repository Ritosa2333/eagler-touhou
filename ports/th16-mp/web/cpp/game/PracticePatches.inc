// Generated from rueee/thprac master_2 (MIT), TH16 source SHA-256 76440cfbef1966fd628046bc9be9191b289115533757da8b2f8833d67565eea5.
    void ECLJump(ECLHelper& ecl, unsigned int start, unsigned int dest, int at_frame, int ecl_time = 0)
    {
        ecl.SetPos(start);
        ecl << ecl_time << 0x0018000C << 0x02ff0000 << 0x00000000 << dest - start << at_frame;
    }
    void ECLST6Background(ECLHelper& ecl, int ordinal)
    {
        ecl.SetFile(2);

        ECLJump(ecl, 0x4b4, 0x768, 1);

        ecl.SetPos(0x768);
        switch (ordinal) {
        case 2:
        case 3:
            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00340141 << 0x06ff0000 << 0
                << 12 << "MapleEnemy3" << '\0'
                << 0 << 0 << 100 << 1000 << 0;

            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00140276 << 0x01ff0000 << 0 << ordinal - 1;
            break;
        case 4:
        case 5:
            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00340141 << 0x06ff0000 << 0
                << 12 << "MapleEnemy3" << '\0'
                << 0 << 0 << 100 << 1000 << 0;

            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00140276 << 0x01ff0000 << 0 << ((ordinal == 4) ? 4 : 3);

            ecl << 0 << 0x00340141 << 0x06ff0000 << 0
                << 12 << "MapleEnemy" << ((ordinal == 4) ? '5' : '4') << '\0'
                << 0 << 0 << 100 << 1000 << 0;

            ecl << 0 << 0x0014002a << 0x01ff0001 << 0 << -9931;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9923;
            break;
        case 1:
        case 6:
            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9924;

            ecl << 0 << 0x00140154 << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00340141 << 0x06ff0000 << 0
                << 12 << "MapleEnemy6" << '\0'
                << 0 << 0 << 100 << 1000 << 0;
            ecl << 0 << 0x00340141 << 0x06ff0000 << 0
                << 12 << "MapleEnemy7" << '\0'
                << 0 << 0 << 100 << 1000 << 0;

            ecl << 0 << 0x0014002a << 0x01ff0001 << 0 << -9931;
            ecl << 0 << 0x0014002b << 0x01ff0001 << 0 << -9923;

            ecl << 0 << 0x00140276 << 0x01ff0000 << 0 << 5;
            break;
        default:
            break;
        }

        ecl << 0 << 0x00140017 << 0x01ff0000 << 0 << 101
            << 0 << 0x0014012e << 0x01ff0000 << 0 << 3;
        ECLJump(ecl, ecl.GetPos(), 0x4dc, 0);
    }
    void THStageWarp(ECLHelper& ecl, int stage, int portion)
    {
        if (stage == 1) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x7c10, 0x7df8, 60, 90); // 0x7f14
                ECLJump(ecl, 0x5070, 0x50a4, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x7c10, 0x7e94, 60, 90);
                ecl << pair{0x60d4, 0};
                break;
            case 4:
                ECLJump(ecl, 0x7c10, 0x7e94, 60, 90);
                ECLJump(ecl, 0x5160, 0x51d0, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 2) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x77c8, 0x79b0, 60, 90);
                ECLJump(ecl, 0x4070, 0x40f8, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x77c8, 0x79b0, 60, 90);
                ECLJump(ecl, 0x4070, 0x412c, 0, 0);
                break;
            case 4:
                ECLJump(ecl, 0x77c8, 0x79b0, 60, 90);
                ECLJump(ecl, 0x4070, 0x4194, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 3) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x8648, 0x88bc, 60, 90); // 0x8960
                ECLJump(ecl, 0x5248, 0x527c, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x8648, 0x88bc, 60, 90); // 0x8960
                ECLJump(ecl, 0x5248, 0x52b0, 0, 0);
                break;
            case 4:
                ECLJump(ecl, 0x8648, 0x88bc, 60, 90); // 0x8960
                ECLJump(ecl, 0x5248, 0x5318, 0, 0);
                break;
            case 5:
                ECLJump(ecl, 0x8648, 0x8960, 60, 90);
                break;
            case 6:
                ECLJump(ecl, 0x8648, 0x8960, 60, 90);
                ECLJump(ecl, 0x536c, 0x539c, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 4) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x9bb0, 0x9e24, 60, 90); // 0x9ec0
                ECLJump(ecl, 0x6244, 0x6278, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x9bb0, 0x9e24, 60, 90); // 0x9ec0
                ECLJump(ecl, 0x6244, 0x62ac, 0, 0);
                break;
            case 4:
                ECLJump(ecl, 0x9bb0, 0x9ec0, 60, 90);
                break;
            case 5:
                ECLJump(ecl, 0x9bb0, 0x9ec0, 60, 90);
                ECLJump(ecl, 0x6314, 0x6348, 0, 0);
                break;
            case 6:
                if (thPracParam.phase == 1) {
                    ECLJump(ecl, 0x8B28, 0x8648, 0, 0);
                }
                ECLJump(ecl, 0x9bb0, 0x9ec0, 60, 90);
                ECLJump(ecl, 0x6314, 0x63a8, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 5) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x9070, 0x925c, 60, 90); // 0x92f8
                ECLJump(ecl, 0x4a94, 0x4ac8, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x9070, 0x925c, 60, 90); // 0x92f8
                ECLJump(ecl, 0x4a94, 0x4afc, 0, 0);
                break;
            case 4:
                ECLJump(ecl, 0x9070, 0x925c, 60, 90); // 0x92f8
                ECLJump(ecl, 0x4a94, 0x4b30, 0, 0);
                break;
            case 5:
                ECLJump(ecl, 0x9070, 0x925c, 60, 90); // 0x92f8
                ECLJump(ecl, 0x4a94, 0x4b64, 0, 0);
                break;
            case 6:
                ECLJump(ecl, 0x9070, 0x92f8, 60, 90);
                ecl << pair{0x7418, 0};
                break;
            case 7:
                ECLJump(ecl, 0x9070, 0x92f8, 60, 90);
                ECLJump(ecl, 0x4bcc, 0x4c00, 0, 0);
                break;
            case 8:
                ECLJump(ecl, 0x9070, 0x92f8, 60, 90);
                ECLJump(ecl, 0x4bcc, 0x4c60, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 6) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x5698, 0x58ac, 60, 90);
                ECLJump(ecl, 0x34c0, 0x34f4, 0, 0);
                ecl << pair{0x3aac, 0};
                break;
            case 3:
                ECLJump(ecl, 0x5698, 0x58ac, 60, 90);
                ECLJump(ecl, 0x34c0, 0x3538, 0, 0);
                break;
            default:
                break;
            }
        } else if (stage == 7) {
            switch (portion) {
            case 1:
                break;
            case 2:
                ECLJump(ecl, 0x988c, 0x9b18, 60, 90); // 0x9c1c
                ECLJump(ecl, 0x614c, 0x6180, 0, 0);
                break;
            case 3:
                ECLJump(ecl, 0x988c, 0x9b18, 60, 90); // 0x9c1c
                ECLJump(ecl, 0x614c, 0x61b4, 0, 0);
                break;
            case 4:
                ECLJump(ecl, 0x988c, 0x9b18, 60, 90); // 0x9c1c
                ECLJump(ecl, 0x614c, 0x61e8, 0, 0);
                break;
            case 5:
                ECLJump(ecl, 0x988c, 0x9c1c, 60, 90);
                break;
            case 6:
                ECLJump(ecl, 0x988c, 0x9c1c, 60, 10);
                ECLJump(ecl, 0x623c, 0x6284, 0, 0);
                break;
            case 7:
                ECLJump(ecl, 0x988c, 0x9c1c, 60, 90);
                ECLJump(ecl, 0x623c, 0x62e0, 0, 0);
                break;
            case 8:
                ECLJump(ecl, 0x988c, 0x9c1c, 60, 90);
                ECLJump(ecl, 0x623c, 0x633c, 0, 0);
                break;
            default:
                break;
            }
        }
    }
    void THPatch(ECLHelper& ecl, i32 section)
    {
        switch (section) {
        case TH16_ST1_MID1:
            ECLJump(ecl, 0x7be8, 0x7e50, 60);
            break;
        case TH16_ST1_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x7be8, 0x7f00, 60);
            else
                ECLJump(ecl, 0x7be8, 0x7f14, 60);
            break;
        case TH16_ST1_BOSS2:
            ECLJump(ecl, 0x7be8, 0x7f14, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x3cc, 0x4b4, 1); // Utilize Spell Practice Jump
            ecl << pair{0x4c4, 1700}; // Set Health
            ecl << pair{0x4e4, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x1ba8, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST1_BOSS3:
            ECLJump(ecl, 0x7be8, 0x7f14, 60);
            ecl.SetFile(2);
            ecl << pair{0x604, (int8_t)0x32}; // Change Nonspell
            ecl << pair{0x1044, (int16_t)0} << pair{0x1174, (int16_t)0}; // Disable Item Drops & SE
            break;
        case TH16_ST1_BOSS4:
            ECLJump(ecl, 0x7be8, 0x7f14, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x3cc, 0x4b4, 1); // Utilize Spell Practice Jump
            ecl << pair{0x4c4, 1700}; // Set Health
            ecl << pair{0x4e4, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x2778, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST2_MID1:
            ECLJump(ecl, 0x77c8, 0x7a34, 60);
            break;
        case TH16_ST2_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x77c8, 0x7a74, 60);
            else {
                ECLJump(ecl, 0x77c8, 0x7a88, 60);
                ecl.SetFile(2);
                ECLJump(ecl, 0x144, 0x4a88, 0);
                ECLJump(ecl, 0x4d50, 0x360, 1);
            }
            break;
        case TH16_ST2_BOSS2:
            ECLJump(ecl, 0x77c8, 0x7a88, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x144, 0x4a88, 0);
            ECLJump(ecl, 0x4d50, 0x360, 1);

            ECLJump(ecl, 0x360, 0x448, 1); // Utilize Spell Practice Jump
            ecl << pair{0x458, 2100}; // Set Health
            ecl << pair{0x478, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x1bc4, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST2_BOSS3:
            ECLJump(ecl, 0x77c8, 0x7a88, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x144, 0x4a88, 0);
            ECLJump(ecl, 0x4d50, 0x360, 1);

            ecl << pair{0x67c, (int8_t)0x32}; // Change Nonspell
            ecl << pair{0xe28, (int16_t)0} << pair{0xf74, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x10ec, 59} << pair{0x1138, 0} << pair{0xd5c, 60}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST2_BOSS4:
            ECLJump(ecl, 0x77c8, 0x7a88, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x144, 0x4a88, 0);
            ECLJump(ecl, 0x4d50, 0x360, 1);

            ECLJump(ecl, 0x360, 0x448, 1); // Utilize Spell Practice Jump
            ecl << pair{0x458, 2200}; // Set Health
            ecl << pair{0x478, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x2b70, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST2_BOSS5:
            ECLJump(ecl, 0x77c8, 0x7a88, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x144, 0x4a88, 0);
            ECLJump(ecl, 0x4d50, 0x360, 1);

            ECLJump(ecl, 0x360, 0x448, 1); // Utilize Spell Practice Jump
            ecl << pair{0x458, 3000}; // Set Health
            ecl << pair{0x478, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0x3b50, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST3_MID1:
            ECLJump(ecl, 0x8648, 0x891c, 60);
            break;
        case TH16_ST3_MID2:
            ECLJump(ecl, 0x8648, 0x891c, 60);
            ecl.SetFile(3);
            ECLJump(ecl, 0x268, 0x2b8, 0);
            ECLJump(ecl, 0x4b8, 0x508, 0);
            ECLJump(ecl, 0x51c, 0x5b4, 0);
            ecl << pair{0xdfc, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST3_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x8648, 0x89cc, 60);
            else
                ECLJump(ecl, 0x8648, 0x89e0, 60);
            break;
        case TH16_ST3_BOSS2:
            ECLJump(ecl, 0x8648, 0x89e0, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x448, 0x530, 1); // Utilize Spell Practice Jump
            ecl << pair{0x540, 2000}; // Set Health
            ecl << pair{0x560, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x2638, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST3_BOSS3:
            ECLJump(ecl, 0x8648, 0x89e0, 60);
            ecl.SetFile(2);
            ecl << pair{0x764, (int8_t)0x32}; // Change Nonspell
            ecl << pair{0x10a8, (int16_t)0} << pair{0x11d8, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x1398, 0} << pair{0xfdc, 60}; // Change Wait Time & Inv. Time
            break;
        case TH16_ST3_BOSS4:
            ECLJump(ecl, 0x8648, 0x89e0, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x448, 0x530, 1); // Utilize Spell Practice Jump
            ecl << pair{0x540, 2100}; // Set Health
            ecl << pair{0x560, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x3138, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST3_BOSS5:
            ECLJump(ecl, 0x8648, 0x89e0, 60);
            ecl.SetFile(2);
            ecl << pair{0x764, (int8_t)0x33}; // Change Nonspell
            ecl << pair{0x1c14, (int16_t)0} << pair{0x1d44, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x1f18, 0} << pair{0x1ebc, 60}; // Change Wait Time & Inv. Time
            break;
        case TH16_ST3_BOSS6:
            ECLJump(ecl, 0x8648, 0x89e0, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x448, 0x530, 1); // Utilize Spell Practice Jump
            ecl << pair{0x540, 1700}; // Set Health
            ecl << pair{0x560, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0x44a4, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST4_MID1:
            ECLJump(ecl, 0x9bb0, 0x9e7c, 60);
            break;
        case TH16_ST4_MID2:
            ECLJump(ecl, 0x9bb0, 0x9ec0, 60);
            ECLJump(ecl, 0x6314, 0x6368, 0);
            ecl << pair{0x6378, 60};
            break;
        case TH16_ST4_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x9bb0, 0x9f70, 60);
            else
                ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            break;
        case TH16_ST4_BOSS2:
            ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x454, 0x53c, 1); // Utilize Spell Practice Jump
            ecl << pair{0x54c, 2300}; // Set Health
            ecl << pair{0x56c, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x252c, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST4_BOSS3:
            ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            ecl.SetFile(2);
            ecl << pair{0x770, (int8_t)0x32}; // Change Nonspell
            ecl << pair{0x1014, (int16_t)0} << pair{0x1144, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x1304, 0} << pair{0xf48, 60}; // Change Wait Time & Inv. Time
            break;
        case TH16_ST4_BOSS4:
            ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x454, 0x53c, 1); // Utilize Spell Practice Jump
            ecl << pair{0x54c, 2200}; // Set Health
            ecl << pair{0x56c, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x314c, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST4_BOSS5:
            ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            ecl.SetFile(2);
            ecl << pair{0x770, (int8_t)0x33}; // Change Nonspell
            ecl << pair{0x19a8, (int16_t)0} << pair{0x1ad8, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x1cac, 0} << pair{0x1c50, 60}; // Change Wait Time & Inv. Time
            break;
        case TH16_ST4_BOSS6:
            ECLJump(ecl, 0x9bb0, 0x9f84, 60);
            ecl.SetFile(2);
            ECLJump(ecl, 0x454, 0x53c, 1); // Utilize Spell Practice Jump
            ecl << pair{0x54c, 2300}; // Set Health
            ecl << pair{0x56c, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0x4698, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_MID1:
            ECLJump(ecl, 0x9070, 0x92b4, 60);
            break;
        case TH16_ST5_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x9070, 0x9364, 60);
            else {
                ECLJump(ecl, 0x9070, 0x9378, 60);
                ecl << pair{0x93ac, (int16_t)0};
                ecl.SetFile(3);
                ecl << pair{0x4bc, 64.0f}; // BossA Pos
                ecl << pair{0x648, (int16_t)0}; // BossA Move
            }
            break;
        case TH16_ST5_BOSS2A:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x700, 0x7e8, 2); // Utilize Spell Practice Jump
            ecl << pair{0x7f8, 2000}; // Set Health
            ecl << pair{0x818, (int8_t)0x31}; // Set Spell Ordinal
            ECLJump(ecl, 0x6d38, 0x70f8, 1); // Utilize Wait Loop
            ecl << pair{0x7230, (int16_t)0} << pair{0x8d18, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_BOSS2B:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x6d38, 0x6e20, 1); // Utilize Spell Practice Jump
            ecl << pair{0x6e30, 2000}; // Set Health
            ecl << pair{0x6e50, (int8_t)0x31}; // Set Spell Ordinal
            ECLJump(ecl, 0x700, 0xae0, 2); // Utilize Wait Loop
            ecl << pair{0x7b04, (int16_t)0} << pair{0x8d18, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_BOSS3:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ecl << pair{0xb58, (int8_t)0x32}; // Change Nonspell
            ECLJump(ecl, 0x6d38, 0x70f8, 1); // Utilize Wait Loop

            // Boss A
            ecl << pair(0x4bc, -64.0f) << pair{0x4c0, 128.0f}; // Spawn Pos
            ecl << pair{0x22f0, (int16_t)0} << pair{0x3dfc, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x3fc4, (int16_t)0} << pair{0x4000, 0} << pair{0x3cd8, 0}; // Void Move, Change Wait Time & Inv. Time

            // Boss B
            ecl << pair{0x6b24, 64.0f} << pair{0x6b28, 128.0f}; // Spawn Pos
            ecl << pair{0x2eb0, (int16_t)0}; // Disable SE
            ecl << pair{0x3078, (int16_t)0} << pair{0x30b4, 0} << pair{0x2d8c, 0}; // Void Move, Change Wait Time & Inv. Time
            break;
        case TH16_ST5_BOSS4A:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x700, 0x7e8, 2); // Utilize Spell Practice Jump
            ecl << pair{0x7f8, 2000}; // Set Health
            ecl << pair{0x818, (int8_t)0x32}; // Set Spell Ordinal
            ECLJump(ecl, 0x6d38, 0x70f8, 1); // Utilize Wait Loop
            ecl << pair{0x9a94, (int16_t)0} << pair{0x8d18, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_BOSS4B:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x6d38, 0x6e20, 1); // Utilize Spell Practice Jump
            ecl << pair{0x6e30, 2000}; // Set Health
            ecl << pair{0x6e50, (int8_t)0x32}; // Set Spell Ordinal
            ECLJump(ecl, 0x700, 0xae0, 2); // Utilize Wait Loop
            ecl << pair{0xa0b4, (int16_t)0} << pair{0x8d18, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_BOSS5:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ecl << pair{0xb58, (int8_t)0x33}; // Change Nonspell
            ECLJump(ecl, 0x6d38, 0x70f8, 1); // Utilize Wait Loop

            // Boss A
            ecl << pair{0x668, (int16_t)0}; // Disable 504
            ecl << pair{0x4bc, 0.0f} << pair{0x4c0, 144.0f}; // Spawn Pos
            ecl << pair{0x42d0, (int16_t)0} << pair{0x5d9c, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x5f64, (int16_t)0} << pair{0x5fa0, 0} << pair{0x5c78, 0}; // Void Move, Change Wait Time & Inv. Time

            // Boss B
            ecl << pair{0x6cb0, (int16_t)0}; // Disable 504
            ecl << pair{0x6b24, 0.0f} << pair{0x6b28, 64.0f}; // Spawn Pos
            ecl << pair{0x4e40, (int16_t)0}; // Disable SE
            ecl << pair{0x5008, (int16_t)0} << pair{0x5044, 0} << pair{0x4d1c, 0}; // Void Move, Change Wait Time & Inv. Time
            break;
        case TH16_ST5_BOSS6:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x700, 0x7e8, 2); // Utilize Spell Practice Jump
            ecl << pair{0x7f8, 2300}; // Set Health
            ecl << pair{0x818, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0xbb38, (int16_t)0}; // Disable Item Drops

            ECLJump(ecl, 0x6d38, 0x6e20, 1); // Utilize Spell Practice Jump
            ecl << pair{0x6e30, 2300}; // Set Health
            ECLJump(ecl, 0x6e34, 0x70f8, 1); // Utilize Wait Loop
            ecl << pair{0xbd00, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST5_BOSS7:
            ECLJump(ecl, 0x9070, 0x9378, 60);
            ecl << pair{0x93ac, (int16_t)0};
            ecl.SetFile(3);
            ecl << pair{0x4bc, 64.0f}; // BossA Pos
            ecl << pair{0x648, (int16_t)0}; // BossA Move

            ECLJump(ecl, 0x700, 0x7e8, 2); // Utilize Spell Practice Jump
            ecl << pair{0x7f8, 3000}; // Set Health
            ecl << pair{0x818, (int8_t)0x34}; // Set Spell Ordinal
            ecl << pair{0x6230, (int16_t)0}; // Disable Item Drops

            ECLJump(ecl, 0x6d38, 0x6e20, 1); // Utilize Spell Practice Jump
            ecl << pair{0x6e30, 3000}; // Set Health
            ecl << pair{0x6e50, (int8_t)0x34}; // Set Spell Ordinal
            ecl << pair{0x636c, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_BOSS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x56c0, 0x592c, 60);
            else
                ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 1);
            break;
        case TH16_ST6_BOSS2:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 1);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 2400}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x4bd8, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_BOSS3:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 2);
            ecl << pair{0xef4, 0x32}; // Nonspell Ordinal
            ecl << pair{0x17b8, 0}; // Invincible time
            ECLJump(ecl, 0x1860, 0x1920, 0); // Skip Background change
            ecl << pair{0x1964, (int16_t)0} << pair{0x1a94, (int16_t)0}; // Void Item Drop & SE
            ECLJump(ecl, 0x1c08, 0x1c58, 0); // Skip Wait & SE
            break;
        case TH16_ST6_BOSS4:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 2);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 2400}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x59b0, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_BOSS5:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 3);
            ecl << pair{0xef4, 0x33}; // Nonspell Ordinal
            ecl << pair{0x2140, 0}; // Invincible time
            ECLJump(ecl, 0x21e8, 0x22c0, 0); // Skip Background change
            ecl << pair{0x22ec, (int16_t)0} << pair{0x241c, (int16_t)0}; // Void Item Drop & SE
            ECLJump(ecl, 0x2590, 0x25e0, 0); // Skip Wait & SE
            break;
        case TH16_ST6_BOSS6:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 3);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 2500}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0x6d1c, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_BOSS7:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 4);
            ecl << pair{0xef4, 0x34}; // Nonspell Ordinal
            ecl << pair{0x2b4c, 0}; // Invincible time
            ECLJump(ecl, 0x2bf4, 0x2d10, 0); // Skip Background change
            ecl << pair{0x2d54, (int16_t)0} << pair{0x2e84, (int16_t)0}; // Void Item Drop & SE
            ECLJump(ecl, 0x2ff8, 0x3048, 0); // Skip Wait & SE
            break;
        case TH16_ST6_BOSS8:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 4);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 3000}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x34}; // Set Spell Ordinal
            ecl << pair{0x7dbc, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_BOSS9:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 5);
            ecl << pair{0xef4, 0x35}; // Nonspell Ordinal
            ecl << pair{0x3608, 0}; // Invincible time
            ECLJump(ecl, 0x36b0, 0x37cc, 0); // Skip Background change
            ecl << pair{0x3810, (int16_t)0} << pair{0x3940, (int16_t)0}; // Void Item Drop & SE
            ECLJump(ecl, 0x3ab4, 0x3b04, 0); // Skip Wait & SE
            break;
        case TH16_ST6_BOSS10:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 5);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 4200}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x35}; // Set Spell Ordinal
            ecl << pair{0x8a68, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST6_SPRING_FINAL:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 6);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 5000}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x36}; // Set Spell Ordinal
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xe98, 3500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xe98, 2500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa340, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xe98, 1500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa340, (int16_t)0};
                ecl << pair{0xa4b4, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case TH16_ST6_SUMMER_FINAL:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 6);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 5000}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x37}; // Set Spell Ordinal
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xe98, 3500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xe98, 2500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc618, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xe98, 1500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc618, (int16_t)0};
                ecl << pair{0xc78c, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case TH16_ST6_AUTUMN_FINAL:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 6);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 3200}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x38}; // Set Spell Ordinal
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xdc48, 2400}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xdc48, 1600}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xe328, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xdc48, 800}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xe328, (int16_t)0};
                ecl << pair{0xe49c, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            case 4:
                ecl << pair { 0xe088, (int16_t)542 };
                break;
            default:
                break;
            }
            break;
        case TH16_ST6_WINTER_FINAL:
            ECLJump(ecl, 0x56c0, 0x5940, 60);
            ecl.SetFile(2);
            ECLST6Background(ecl, 6);
            ECLJump(ecl, 0x680, 0xe88, 1); // Utilize Spell Practice Jump
            ecl << pair{0xe98, 5300}; // Set Health
            ecl << pair{0xeb8, (int8_t)0x39}; // Set Spell Ordinal
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xfa40, 3700}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xfa40, 2600}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0x10120, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xfa40, 1500}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0x10120, (int16_t)0};
                ecl << pair{0x10294, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case TH16_ST7_MID1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x988c, 0x9b4c, 60);
            else {
                ECLJump(ecl, 0x988c, 0x9b84, 60);

                // Boss A
                ecl.SetFile(2);
                ECLJump(ecl, 0x1f0, 0x720, 0);
                ecl.SetPos(0x720);
                ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
                ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0
                    << 0 << 0x0014002b << 0x01ff0001 << 0 << -9949;
                ECLJump(ecl, ecl.GetPos(), 0x218, 0);
                ECLJump(ecl, 0x458, 0x4a8, 0);
                ECLJump(ecl, 0x4bc, 0x50c, 0);

                // Boss B
                ecl.SetFile(3);
                ECLJump(ecl, 0x7e0, 0xc40, 0);
                ecl.SetPos(0xc40);
                ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
                ecl << 0 << 0x0014002a << 0x01ff0001 << 0 << -9914
                    << 0 << 0x0014002b << 0x01ff0001 << 0 << -9925;
                ECLJump(ecl, ecl.GetPos(), 0x808, 0);
                ECLJump(ecl, 0x978, 0x9c8, 0);
                ECLJump(ecl, 0x9dc, 0xa2c, 0);
            }
            break;
        case TH16_ST7_MID2:
            ECLJump(ecl, 0x988c, 0x9b84, 60);

            // Boss A
            ecl.SetFile(2);
            ECLJump(ecl, 0x1f0, 0x720, 0);
            ecl.SetPos(0x720);
            ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0
                << 0 << 0x0014002b << 0x01ff0001 << 0 << -9949;
            ECLJump(ecl, ecl.GetPos(), 0x218, 0);
            ECLJump(ecl, 0x458, 0x4a8, 0);
            ECLJump(ecl, 0x4bc, 0x5a8, 0);

            // Boss B
            ecl.SetFile(3);
            ECLJump(ecl, 0x7e0, 0xc40, 0);
            ecl.SetPos(0xc40);
            ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
            ecl << 0 << 0x0014002a << 0x01ff0001 << 0 << -9914
                << 0 << 0x0014002b << 0x01ff0001 << 0 << -9925;
            ECLJump(ecl, ecl.GetPos(), 0x808, 0);
            ECLJump(ecl, 0x978, 0x9c8, 0);
            ECLJump(ecl, 0x9dc, 0xac8, 0);
            break;
        case TH16_ST7_MID3:
            ECLJump(ecl, 0x988c, 0x9b84, 60);

            // Boss A
            ecl.SetFile(2);
            ECLJump(ecl, 0x1f0, 0x720, 0);
            ecl.SetPos(0x720);
            ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
            ecl << 0 << 0x0014002a << 0x01ff0000 << 0 << 0
                << 0 << 0x0014002b << 0x01ff0001 << 0 << -9949;
            ECLJump(ecl, ecl.GetPos(), 0x218, 0);
            ECLJump(ecl, 0x458, 0x4a8, 0);
            ECLJump(ecl, 0x4bc, 0x644, 0);

            // Boss B
            ecl.SetFile(3);
            ECLJump(ecl, 0x7e0, 0xc40, 0);
            ecl.SetPos(0xc40);
            ecl << 0 << 0x00140203 << 0x01ff0000 << 0 << 101;
            ecl << 0 << 0x0014002a << 0x01ff0001 << 0 << -9914
                << 0 << 0x0014002b << 0x01ff0001 << 0 << -9925;
            ECLJump(ecl, ecl.GetPos(), 0x808, 0);
            ECLJump(ecl, 0x978, 0x9c8, 0);
            ECLJump(ecl, 0x9dc, 0xb64, 0);
            break;
        case TH16_ST7_END_NS1:
            if (thPracParam.dlg)
                ECLJump(ecl, 0x988c, 0x9c88, 60);
            else
                ECLJump(ecl, 0x988c, 0x9c9c, 60);
            break;
        case TH16_ST7_END_S1:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 3000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x31}; // Set Spell Ordinal
            ecl << pair{0x5958, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS2:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x32}; // Change Nonspell
            ecl << pair{0x19bc, (int16_t)0} << pair{0x1aec, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x1c80, 59} << pair{0x1ca0, 0} << pair{0x18e4, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S2:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 2000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x32}; // Set Spell Ordinal
            ecl << pair{0x78b8, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS3:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x33}; // Change Nonspell
            ecl << pair{0x21cc, (int16_t)0} << pair{0x22fc, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x2490, 59} << pair{0x24b0, 0} << pair{0x20f4, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S3:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 3500}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x33}; // Set Spell Ordinal
            ecl << pair{0x88e4, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS4:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x34}; // Change Nonspell
            ecl << pair{0x29dc, (int16_t)0} << pair{0x2b0c, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x2ca0, 59} << pair{0x2cd0, 0} << pair{0x2904, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S4:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 2700}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x34}; // Set Spell Ordinal
            ecl << pair{0x9450, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS5:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x35}; // Change Nonspell
            ecl << pair{0x31fc, (int16_t)0} << pair{0x332c, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x34e8, 0} << pair{0x3124, 0}; // Change Wait Time & Inv. Time
            ecl << pair{0x49c, 0.0f} << pair{0x4a0, 356.0f}; // Boss Pos
            break;
        case TH16_ST7_END_S5:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 2000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x35}; // Set Spell Ordinal
            ecl << pair{0x9ecc, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS6:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x36}; // Change Nonspell
            ecl << pair{0x3d94, (int16_t)0} << pair{0x3ec4, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x4058, 59} << pair{0x4088, 0} << pair{0x3cbc, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S6:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 3000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x36}; // Set Spell Ordinal
            ecl << pair{0xaaec, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS7:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x37}; // Change Nonspell
            ecl << pair{0x45b4, (int16_t)0} << pair{0x46e4, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x4878, 59} << pair{0x48a8, 0} << pair{0x44dc, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S7:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 3000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x37}; // Set Spell Ordinal
            ecl << pair{0xb384, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_NS8:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);
            ecl << pair{0xf58, (int8_t)0x38}; // Change Nonspell
            ecl << pair{0x4dd4, (int16_t)0} << pair{0x4f04, (int16_t)0}; // Disable Item Drops & SE
            ecl << pair{0x5098, 59} << pair{0x50c8, 0} << pair{0x4cfc, 0}; // Change Move Time, Wait Time & Inv. Time
            break;
        case TH16_ST7_END_S8:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 2400}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x38}; // Set Spell Ordinal
            ecl << pair{0xbdb8, (int16_t)0}; // Disable Item Drops
            break;
        case TH16_ST7_END_S9:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 3000}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x39}; // Set Spell Ordinal
            ecl << pair{0x55f4, (int16_t)0}; // Disable Item Drops
            ecl << pair{0x49c, 0.0f} << pair{0x4a0, 416.0f}; // Boss Pos
            ECLJump(ecl, 0x62c, 0x6d8, 0); // Skip 503(3)
            ECLJump(ecl, 0x794, 0x84c, 3); // Skip 504
            break;
        case TH16_ST7_END_S10:
            ECLJump(ecl, 0x988c, 0x9c9c, 60);
            ecl.SetFile(4);

            ECLJump(ecl, 0x8d0, 0x970, 3); // Utilize Spell Practice Jump
            ecl << pair{0x980, 5500}; // Set Health
            ecl << pair{0x9a0, (int8_t)0x31};
            ecl << pair{0x9a1, (int8_t)0x30}; // Set Spell Ordinal
            ecl << pair{0x49c, 0.0f} << pair{0x4a0, 416.0f}; // Boss Pos
            ECLJump(ecl, 0x794, 0x84c, 3); // Skip 504

            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0x980, 4000};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                break;
            case 2:
                ecl << pair{0x980, 2500};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                ECLJump(ecl, 0x62f0, 0x634c, 90);
                break;
            case 3:
                ecl << pair{0x980, 1000};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                ECLJump(ecl, 0x62f0, 0x634c, 90);
                ECLJump(ecl, 0x6370, 0x63cc, 90);
                break;
            default:
                break;
            }
            break;
        default:
            break;
        }
    }
    void THPatchSP(ECLHelper& ecl, i32 spell_id)
    {
        switch (spell_id) {
        case 90:
        case 91:
        case 92:
        case 93:
            ecl.SetFile(2);
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xbec, 3500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xbec, 2500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa340, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xbec, 1500}; // Set Health
                ecl << pair{0xa6ec, (int16_t)0}; // Speed Up
                ecl << pair{0xa208, (int16_t)0};
                ecl << pair{0xa340, (int16_t)0};
                ecl << pair{0xa4b4, (int16_t)0};
                ecl << pair{0xa00c, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case 94:
        case 95:
        case 96:
        case 97:
            ecl.SetFile(2);
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xcd0, 3500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xcd0, 2500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc618, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xcd0, 1500}; // Set Health
                ecl << pair{0xc99c, (int16_t)0}; // Speed Up 1
                ecl << pair{0xd774, (int16_t)0}; // Speed Up 2
                ecl << pair{0xc4e0, (int16_t)0};
                ecl << pair{0xc618, (int16_t)0};
                ecl << pair{0xc78c, (int16_t)0};
                ecl << pair{0xc2e4, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case 98:
        case 99:
        case 100:
        case 101:
            ecl.SetFile(2);
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xdc48, 2400}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xdc48, 1600}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xe328, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xdc48, 800}; // Set Health
                ecl << pair{0xe6ac, (int16_t)0}; // Speed Up 1
                ecl << pair{0xf4ec, (int16_t)0}; // Speed Up 2
                ecl << pair{0xe6fc, (int16_t)0}; // Speed Up 3
                ecl << pair{0xe1f0, (int16_t)0};
                ecl << pair{0xe328, (int16_t)0};
                ecl << pair{0xe49c, (int16_t)0};
                ecl << pair{0xdff4, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case 102:
        case 103:
        case 104:
        case 105:
            ecl.SetFile(2);
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xfa40, 3700}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            case 2:
                ecl << pair{0xfa40, 2600}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0x10120, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            case 3:
                ecl << pair{0xfa40, 1500}; // Set Health
                ecl << pair{0x104a4, (int16_t)0}; // Speed Up 1
                ecl << pair{0x11764, (int16_t)0}; // Speed Up 2
                ecl << pair{0xffe8, (int16_t)0};
                ecl << pair{0x10120, (int16_t)0};
                ecl << pair{0x10294, (int16_t)0};
                ecl << pair{0xfdec, (int16_t)0}; // Disable Anm
                break;
            default:
                break;
            }
            break;
        case 118:
            ecl.SetFile(4);
            switch (thPracParam.phase) {
            case 1:
                ecl << pair{0xefc, 4000};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                break;
            case 2:
                ecl << pair{0xefc, 2500};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                ECLJump(ecl, 0x62f0, 0x634c, 90);
                break;
            case 3:
                ecl << pair{0xefc, 1000};
                ECLJump(ecl, 0x6270, 0x62cc, 90);
                ECLJump(ecl, 0x62f0, 0x634c, 90);
                ECLJump(ecl, 0x6370, 0x63cc, 90);
                break;
            default:
                break;
            }
            break;
        default:
            break;
        }
    }

    inline static constexpr u8 stage5_fix[] = {
        0x00, 0x00, 0x00, 0x00, 0x2A, 0x00, 0x14, 0x00, 0x01, 0x00, 0xFF, 0x01,
        0x00, 0x00, 0x00, 0x00, 0x3D, 0xD9, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00,
        0x2A, 0x00, 0x14, 0x00, 0x00, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3D, 0x00, 0x10, 0x00,
        0x00, 0x00, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x0D, 0x00, 0x18, 0x00, 0x00, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00,
        0x68, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x2A, 0x00, 0x14, 0x00, 0x01, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x46, 0xD9, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x2A, 0x00, 0x14, 0x00,
        0x01, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x3B, 0xD9, 0xFF, 0xFF,
        0x00, 0x00, 0x00, 0x00, 0x3B, 0x00, 0x10, 0x00, 0x00, 0x00, 0xFF, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0D, 0x00, 0x18, 0x00,
        0x00, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00, 0x7C, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x2A, 0x00, 0x14, 0x00,
        0x00, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x2B, 0x00, 0x14, 0x00, 0x01, 0x00, 0xFF, 0x01,
        0x00, 0x00, 0x00, 0x00, 0x3D, 0xD9, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00,
        0x20, 0x03, 0x24, 0x00, 0x01, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00,
        0x3A, 0xD9, 0xFF, 0xFF, 0x0C, 0x00, 0x00, 0x00, 0x42, 0x6F, 0x73, 0x73,
        0x45, 0x73, 0x63, 0x61, 0x70, 0x65, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x0C, 0x00, 0x18, 0x00, 0x00, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00,
        0xB4, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x2A, 0x00, 0x14, 0x00, 0x01, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x46, 0xD9, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x2A, 0x00, 0x14, 0x00,
        0x01, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x3A, 0xD9, 0xFF, 0xFF,
        0x00, 0x00, 0x00, 0x00, 0x3B, 0x00, 0x10, 0x00, 0x00, 0x00, 0xFF, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0D, 0x00, 0x18, 0x00,
        0x00, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00, 0x64, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x2A, 0x00, 0x14, 0x00,
        0x00, 0x00, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x2B, 0x00, 0x14, 0x00, 0x01, 0x00, 0xFF, 0x01,
        0x00, 0x00, 0x00, 0x00, 0x3D, 0xD9, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00,
        0x20, 0x03, 0x24, 0x00, 0x01, 0x00, 0xFF, 0x02, 0x00, 0x00, 0x00, 0x00,
        0x3B, 0xD9, 0xFF, 0xFF, 0x0C, 0x00, 0x00, 0x00, 0x42, 0x6F, 0x73, 0x73,
        0x45, 0x73, 0x63, 0x61, 0x70, 0x65, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x0B, 0x02, 0x10, 0x00, 0x00, 0x00, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0xF9, 0x01, 0x10, 0x00, 0x00, 0x00, 0xFF, 0x00,
        0x00, 0x00, 0x00, 0x00
    };
