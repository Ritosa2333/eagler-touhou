// Included after the production Player, ReplayManager and practice methods.
void resetBorder(int seats) {
    reset(seats);
    multiplayer = seats > 1;
    g_Gui = {};
    g_Overlay = {};
    g_AdvancedOptions = {};
    globals = {};
    g_GameManager.replay = false;
    g_GameManager.isInRetryMenu = g_GameManager.bombsUsed = 0;
    g_GameManager.score = 0;
    g_GameManager.cherry = 100000;
    g_GameManager.cherryMax = 200000;
    g_GameManager.cherryPlus = seats == 3 ? 75000 : 50000;
    g_EffectManager = {};
    replay.replayEventFlags = 0;
    for (int& growth : g_cherryMaxBreakGrowth) growth = 0;
}

void testSharedBorder(int seats) {
    resetBorder(seats);
    g_Gui.dialogue = true;
    g_Player.ActivateBorder();
    for (int frame = 0; frame < 600; ++frame) {
        for (int i = 0; i < seats; ++i) g_Players[i].UpdateBorderAndBombState();
        dialogueTick();
        for (int i = 0; i < seats; ++i) assert(g_Players[i].hasBorder == BORDER_READY);
        assert(!g_Gui.awards && !g_GameManager.score && !g_EffectManager.used);
        assert(replay.replayEventFlags == 0);
    }
    g_Gui.dialogue = false;
    g_Player.UpdateBorderAndBombState();
    assert(IsSharedBorderActive() && g_EffectManager.used == seats);
    assert(g_Gui.starts == seats && replay.replayEventFlags == 8);
    g_Gui.dialogue = true;
    for (int frame = 0; frame < 600; ++frame) {
        dialogueTick();
        assert(g_Gui.awards == 1 && g_GameManager.score == 1100000);
        assert(g_GameManager.cherryMax == 210000 && g_GameManager.cherryPlus == 0);
        assert(!IsSharedBorderActive());
    }
    for (int i = 0; i < seats; ++i) {
        const Player& player = g_Players[i];
        assert(player.hasBorder == BORDER_NONE && player.playerState == PLAYER_STATE_INVULNERABLE);
        assert(player.borderInvulnerabilityTime == 40 && !player.borderEffect);
        assert(!g_EffectManager.pool[i].inUseFlag);
        assert(g_cherryMaxBreakGrowth[i] == (i == 0 ? 10000 : 0));
    }

    // A pending player can precede the active one in dialogue traversal.
    for (int bombSeat = 0; bombSeat < seats; ++bombSeat) {
        resetBorder(seats);
        Player& waiting = g_Players[bombSeat];
        waiting.bombInfo.isInUse = true;
        g_Player.ActivateBorder();
        assert(waiting.hasBorder == BORDER_READY);
        g_Gui.dialogue = true;
        dialogueTick();
        assert(g_Gui.awards == 1 && waiting.hasBorder == BORDER_NONE);
        assert(waiting.playerState == PLAYER_STATE_ALIVE && !waiting.borderInvulnerabilityTime);
        waiting.bombInfo.isInUse = false;
        g_Gui.dialogue = false;
        waiting.UpdateBorderAndBombState();
        assert(!IsSharedBorderActive());
    }

    resetBorder(seats);
    g_Player.hasBorder = BORDER_READY;
    g_Player.BreakBorderNaturally();
    assert(!g_Gui.awards && g_GameManager.score == 0);
    Player& waiting = g_Players[seats - 1];
    waiting.playerState = PLAYER_STATE_SPIRIT;
    g_Player.ActivateBorder();
    assert(waiting.hasBorder == BORDER_NONE && g_EffectManager.used == seats - 1);
}

void testPracticeStocks() {
    for (bool enabled : {false, true}) for (bool playback : {false, true}) {
        const bool protect = enabled && !playback;
        for (int stock : {0, 1, 3}) {
            resetBorder(1);
            g_Overlay.infiniteBombs = enabled;
            g_GameManager.replay = playback;
            globals.bombsRemaining = stock;
            g_Player.bomb = true;
            g_Player.UpdateBorderAndBombState();
            assert(globals.bombsRemaining == (stock && !protect ? stock - 1 : stock));
            assert(g_GameManager.bombsUsed == (stock > 0));
            assert(g_Player.bombInfo.isInUse == (stock > 0));
            assert(replay.replayEventFlags == (stock > 0 ? 1u : 0u));
        }
        for (bool mapLastLife : {false, true}) for (int stock : {0, 1, 3}) {
            resetBorder(1);
            g_GameManager.replay = playback;
            g_Overlay.infiniteLives = enabled;
            g_AdvancedOptions.mapInfiniteLivesToNoContinue = mapLastLife;
            globals.livesRemaining = stock;
            g_Player.playerState = PLAYER_STATE_DEAD;
            g_Player.respawnTimer = 0;
            g_Player.invulnerabilityTimer = 30;
            const bool respawn = stock > 0 || protect;
            const int result = g_Player.UpdateDeath();
            assert(result == int(respawn));
            assert(g_GameManager.isInRetryMenu == !respawn);
            const bool spent = stock > 0 && (!protect || mapLastLife);
            assert(globals.livesRemaining == stock - int(spent));
            assert(globals.bombsRemaining == (respawn ? shooter.initialBombs : 0));
        }
        for (int stock : {0, 1}) for (int value : {0, 15, 16, 17, 128}) {
            resetBorder(1);
            g_GameManager.replay = playback;
            g_Overlay.infinitePower = enabled;
            globals.livesRemaining = stock;
            globals.currentPower = value;
            g_Player.playerState = PLAYER_STATE_DEAD;
            g_Player.respawnTimer = 1;
            g_Player.UpdateDeath();
            assert(globals.currentPower == (protect ? value : stock ? std::max(0, value - 16) : 0));
            const auto& drops = g_ItemManager.emitted;
            if (stock) {
                assert(drops.size() == 6 && drops.front() == ITEM_POWER_BIG);
                assert(std::count(drops.begin(), drops.end(), ITEM_POWER_SMALL) == 5);
            } else {
                assert(drops == std::vector<int>(5, ITEM_FULL_POWER));
            }
            assert(replay.replayEventFlags == 4 && g_Gui.powerDisplayUpdateFrames == 2);
        }
    }
}

void testBorderAndPractice() {
    for (int seats : {2, 3}) testSharedBorder(seats);
    testPracticeStocks();
    resetBorder(3);
}
