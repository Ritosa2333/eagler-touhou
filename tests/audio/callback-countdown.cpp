#include "Gui.cpp"

#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
extern "C" EMSCRIPTEN_KEEPALIVE int TouhouDebugCountdownAudioStep(
    i32 secondsRemaining, i32 rollbackLastSecondsRemaining, i32 phaseSpellcardId,
    i32 spellActive, i32 reset)
{
    if (reset)
        ResetSpellcardCountdownAudio();
    const auto oldActive = g_EnemyManager.spellcardInfo.isActive;
#ifdef TEST_TH06
    auto &index = g_EnemyManager.spellcardInfo.idx;
#else
    auto &index = g_EnemyManager.spellcardInfo.spellcardIdx;
#endif
    const auto oldIdx = index;
    g_EnemyManager.spellcardInfo.isActive = spellActive ? 1u : 0u;
    index = phaseSpellcardId;
    const bool play = ShouldPlaySpellcardCountdownWarning(
        secondsRemaining, rollbackLastSecondsRemaining);
    g_EnemyManager.spellcardInfo.isActive = oldActive;
    index = oldIdx;
    if (play)
#ifdef TEST_TH06
        g_SoundPlayer.PlaySoundByIdx(SOUND_1D);
#else
        g_SoundPlayer.PlaySoundByIdx(SOUND_LOW_SPELL_TIME_WARNING, 0);
#endif
    return play ? 1 : 0;
}
#endif
