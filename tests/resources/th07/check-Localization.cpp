#include "Localization.cpp"

namespace Localization
{
bool DebugAsciiTableSelfTest()
{
    AsciiEntryView fullPower{};
    if (!LookupAscii("Full Power Mode!", fullPower) ||
        std::strcmp(fullPower.id, "th07 Full Power") != 0 ||
        !fullPower.hasAlignment ||
        std::strcmp(fullPower.baseline, "Full Power Mode!") != 0 ||
        fullPower.extraX != 8.5f ||
        std::strcmp(fullPower.text, "Full Power Mode!") != 0)
        return false;

    AsciiEntryView stage1{};
    if (!LookupAscii("Stage1  ", stage1) ||
        std::strcmp(stage1.id, "th06_ascii_replay_stage_1") != 0 ||
        stage1.hasAlignment ||
        std::strcmp(stage1.text, "Stage1  ") != 0)
        return false;

    const char *unknown = "ASCII audit unknown";
    if (LookupAscii(unknown, stage1) || AsciiString(unknown) != unknown)
        return false;
    if (std::strcmp(AsciiStringById("th07 Full Power", "fallback"), "fallback") != 0)
        return false;
    return true;
}

bool DebugStringTableSelfTest()
{
    static const char *const requiredIds[] = {
        "th07 Key Shot", "th07 Key Bomb", "th07 Key Slow", "th07 Key Skip",
        "th07 Key Pause", "th07 Key Up", "th07 Key Down", "th07 Key Left",
        "th07 Key Right", "th07 Key ShotSlow", "th07 Key Reset", "th07 Key Quit",
        "th07 Option Player", "th07 Option Graphic", "th07 Option BGM", "th07 Option Sound",
        "th07 Option Window Mode", "th07 Option Slow Mode", "th07 Option Reset",
        "th07 Option Key Config", "th07 Option Quit",
        "th07 Menu Start", "th07 Menu Extra Start", "th07 Menu Practice Start",
        "th07 Menu Replay", "th07 Menu Result", "th07 Menu Music Room", "th07 Menu Option",
        "th07 Menu Quit",
        "th07 Bomb Reimu A unfocused", "th07 Bomb Reimu A focused", "th06 Bomb Reimu B",
        "th07 Bomb Reimu B focused", "th06 Bomb Marisa A", "th07 Bomb Marisa A focused",
        "th07 Bomb Marisa B unfocused", "th06 Bomb Marisa B",
        "th07 Bomb Sakuya A unfocused", "th07 Bomb Sakuya A focused",
        "th07 Bomb Sakuya B unfocused", "th07 Bomb Sakuya B focused",
        "th07 Stats Retries", "th07 Stats Retries +Phantasm",
        "th07 Stats Practice", "th07 Stats Practice +Phantasm",
        "th07 Stats Continue", "th07 Stats Continue +Phantasm",
        "th07 Stats Clear Count", "th07 Stats Clear Count +Phantasm",
        "th07 Stats Character Format", "th07 Stats Character Format +Phantasm",
        "th07 Stats Play Count", "th07 Stats Play Count +Phantasm",
        "th07 Stats Total Playtime", "th07 Stats Time Since Startup",
        "th07 Spell Result Character Select", "th07 Stats Total (All Characters)",
        "th07 Stats SakuyaB", "th07 Stats SakuyaA", "th06 Stats MarisaB",
        "th06 Stats MarisaA", "th06 Stats ReimuB", "th06 Stats ReimuA",
        "th06_log_unable_to_read_file", "th06_log_texture_read_error",
        "th06_log_sound_file_read_error", "th06_log_directsound_init",
        "th06_log_read_only_full_disk", "th06_log_export_failure", "th07_log_Vsync",
        "th07_log_BGM_memory", "th07_log_draw_screen", "th06_log_directinput_usage",
        "th06_log_rasterizer_mode", "th06_log_window_mode", "th06_log_color_composition",
        "th06_log_depth_test", "th06_log_Gouraud_shading", "th06_log_minimum_graphics",
        "th06_log_16bit_textures", "th06_log_fog", "th06_log_vertex",
        "th07_log_reinit_abnormal_config", "th06_log_reinit_missing_config",
        "th06_log_character_init_failure", "th06_log_valid_pad", "th06_log_directinput_init",
        "th06_error_two_instances", "th06_log_tl_hal", "th06_log_direct3d_init_failure",
        "th07_log_refresh_rate_suggestion", "th07_log_async_update_failure",
        "th06_log_hal_unavailable", "th06_log_tl_hal_unavailable", "th07_log_async_vsync_test",
        "th06_log_first_startup_32bit", "th06_log_no_gamepad", "th06_log_header",
    };
    for (const char *id : requiredIds)
    {
        const StringRecord *record = g_Strings.Lookup(id);
        if (record == nullptr || !record->hasTranslation || record->translation.empty())
            return false;
    }
    const char *fallback = "TH07 EST1 audit unknown";
    if (StringById("th07 EST1 unknown id", fallback) != fallback)
        return false;
    static const char retriesFallback[] = "リトライ回数  　 %6d %6d %6d %6d %6d %6d";
    const char *retries = FormatStringById("th07 Stats Retries", retriesFallback);
    if (retries == retriesFallback || std::strstr(retries, "<l$Retries>") == nullptr)
        return false;
    if (FormatStringById("th07 Stats Retries", "%s") != std::string("%s"))
        return false;
    static const char twoInstancesFallback[] = "二つは起動できません\r\n";
    if (LogString(twoInstancesFallback) == twoInstancesFallback)
        return false;
    static const char unableToReadFallback[] = "%sが読み込めないです。\r\n";
    const char *unableToRead = LogString(unableToReadFallback);
    if (unableToRead == unableToReadFallback || std::strstr(unableToRead, "%s") == nullptr)
        return false;
    static const char unknownLogFallback[] = "TH07 log audit unknown";
    if (LogString(unknownLogFallback) != unknownLogFallback)
        return false;
    return true;
}

bool DebugBossImageRowContractSelfTest()
{
    struct Case
    {
        std::uint32_t stage;
        i32 sprite;
        i32 expectedRow;
    };
    static constexpr Case cases[] = {
        {1, -1, 0}, {2, -1, 1}, {3, -1, 2},
        {4, 1197, 3}, {4, 1200, 4}, {4, 1203, 5},
        {5, -1, 6}, {6, -1, 7}, {7, -1, 8}, {8, -1, 9},
    };
    for (const Case &test : cases)
    {
        i32 row = -1;
        if (!ResolveBossImageRow(test.stage, test.sprite, row) || row != test.expectedRow)
            return false;
    }
    for (const i32 invalidSprite : {1196, 1198, 1201, 1204, 1210})
    {
        i32 row = -1;
        if (ResolveBossImageRow(4, invalidSprite, row))
            return false;
    }
    return true;
}
} // namespace Localization
