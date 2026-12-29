#include "Localization.cpp"

namespace Localization
{
bool DebugAsciiTableSelfTest()
{
    AsciiEntryView fullPower{};
    if (!LookupAscii("Full Power Mode!!", fullPower) ||
        std::strcmp(fullPower.id, "th06_ascii_fullpower") != 0 ||
        fullPower.hasAlignment ||
        std::strcmp(fullPower.text, "Full Power Mode!!") != 0)
        return false;

    AsciiEntryView practice{};
    if (!LookupAscii("STAGE %d  %.9d", practice) ||
        std::strcmp(practice.id, "th06_practice_format") != 0)
        return false;
    if (std::strcmp(AsciiStringById("th06_ascii_result_clear", "(C)"), "(C)") != 0 ||
        std::strcmp(AsciiStringById("th06_ascii_centered_stage_format", "STAGE %d"), "STAGE %d") != 0)
        return false;
    const char *unknown = "TH06 ASCII audit unknown";
    if (LookupAscii(unknown, practice) || AsciiString(unknown) != unknown)
        return false;
    return true;
}

bool DebugStringTableSelfTest()
{
    static const char *const requiredIds[] = {
        "th06 BGM In-game format",
        "th06 Bomb Reimu A",
        "th06 Bomb Reimu B",
        "th06 Bomb Marisa A",
        "th06 Bomb Marisa B",
        "th06 Stats ReimuA",
        "th06 Stats ReimuB",
        "th06 Stats MarisaA",
        "th06 Stats MarisaB",
        "th06_error_two_instances",
        "th06_log_header",
        "th06_log_tl_hal",
        "th06_log_directsound_init",
        "th06_log_no_gamepad",
        "th06_log_valid_pad",
        "th06_log_unable_to_read_file",
        "th06_log_directinput_init",
        "th06_log_sound_file_read_error",
        "th06_log_sprite_read_error",
        "th06_log_texture_read_error",
        "th06_log_export_failure",
        "th06_log_read_only_full_disk",
        "th06_log_reinit_corrupt_config",
        "th06_log_reinit_missing_config",
        "th06_log_first_startup_16bit",
        "th06_log_first_startup_32bit",
        "th06_log_character_init_failure",
        "th06_log_tl_hal_unavailable",
        "th06_log_hal_unavailable",
        "th06_log_backbuffer_nonlocking_suggestion",
        "th06_log_direct3d_init_failure",
        "th06_log_refresh_rate",
        "th06_log_vertex",
        "th06_log_fog",
        "th06_log_16bit_textures",
        "th06_log_Gouraud_shading",
        "th06_log_color_composition",
        "th06_log_rasterizer_mode",
        "th06_log_clear_buffer",
        "th06_log_minimum_graphics",
        "th06_log_depth_test",
        "th06_log_force_frame",
        "th06_log_directinput_usage",
        "th06_log_window_mode",
    };
    for (const char *id : requiredIds)
    {
        const StringRecord *record = g_Strings.Lookup(id);
        // EST1 is a contract table, so every ID must exist even when the
        // selected language intentionally has no translation for it.  For
        // example, the current official Russian TH06 stack translates the
        // visible BGM/Bomb/Stats entries but leaves the diagnostic strings to
        // the original Japanese fallback.
        if (record == nullptr)
            return false;
    }
    const char *fallback = "TH06 EST1 audit unknown";
    if (StringById("th06 EST1 unknown id", fallback) != fallback)
        return false;
    static const char twoInstancesFallback[] = "二つは起動できません\n";
    const StringRecord *twoInstancesRecord = g_Strings.Lookup("th06_error_two_instances");
    const char *twoInstances = LogString(twoInstancesFallback);
    if (twoInstancesRecord == nullptr ||
        (twoInstancesRecord->hasTranslation
             ? (twoInstances == twoInstancesFallback ||
                std::strcmp(twoInstances, twoInstancesRecord->translation.c_str()) != 0)
             : twoInstances != twoInstancesFallback))
        return false;
    static const char unableToReadFallback[] = "%sが読み込めないです。\n";
    const StringRecord *unableToReadRecord = g_Strings.Lookup("th06_log_unable_to_read_file");
    const char *unableToRead = LogString(unableToReadFallback);
    if (unableToReadRecord == nullptr || std::strstr(unableToRead, "%s") == nullptr ||
        (unableToReadRecord->hasTranslation
             ? (unableToRead == unableToReadFallback ||
                std::strcmp(unableToRead, unableToReadRecord->translation.c_str()) != 0)
             : unableToRead != unableToReadFallback))
        return false;
    static const char wrongSignatureFallback[] = "%d";
    if (FormatStringById("th06_log_unable_to_read_file", wrongSignatureFallback) != wrongSignatureFallback)
        return false;
    static const char unknownLogFallback[] = "TH06 log audit unknown";
    if (LogString(unknownLogFallback) != unknownLogFallback)
        return false;
    return true;
}
} // namespace Localization
