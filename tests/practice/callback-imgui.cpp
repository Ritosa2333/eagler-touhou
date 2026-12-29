#include "ThpracImGui.cpp"

namespace ThpracImGui
{
bool DebugLifecycleSelfTest()
{
    if (!Initialize())
        return false;

    // The practice catalogue contains less-common Chinese
    // characters. Rebuild the atlas exactly as a Zh-CN thprac session would
    // and prove that every shipped Chinese label resolves to a real glyph,
    // rather than silently using ImFont::FallbackGlyph ('?').
    g_Locale = Locale::ZhCN;
    ImGuiIO &io = ImGui::GetIO();
    if (!BuildLocaleFont(io, g_Locale) || io.FontDefault == nullptr)
    {
        Shutdown();
        return false;
    }

    auto fontContainsUtf8 = [](const ImFont *font, const char *text) {
        if (font == nullptr || text == nullptr)
            return false;
        const unsigned char *cursor = reinterpret_cast<const unsigned char *>(text);
        while (*cursor != 0)
        {
            std::uint32_t codepoint = 0;
            std::size_t length = 0;
            if (cursor[0] < 0x80)
            {
                codepoint = cursor[0];
                length = 1;
            }
            else if ((cursor[0] & 0xe0) == 0xc0 && (cursor[1] & 0xc0) == 0x80)
            {
                codepoint = ((cursor[0] & 0x1f) << 6) | (cursor[1] & 0x3f);
                length = 2;
            }
            else if ((cursor[0] & 0xf0) == 0xe0 && (cursor[1] & 0xc0) == 0x80 &&
                     (cursor[2] & 0xc0) == 0x80)
            {
                codepoint = ((cursor[0] & 0x0f) << 12) | ((cursor[1] & 0x3f) << 6) | (cursor[2] & 0x3f);
                length = 3;
            }
            else if ((cursor[0] & 0xf8) == 0xf0 && (cursor[1] & 0xc0) == 0x80 &&
                     (cursor[2] & 0xc0) == 0x80 && (cursor[3] & 0xc0) == 0x80)
            {
                codepoint = ((cursor[0] & 0x07) << 18) | ((cursor[1] & 0x3f) << 12) |
                            ((cursor[2] & 0x3f) << 6) | (cursor[3] & 0x3f);
                length = 4;
            }
            else
            {
                return false;
            }
            if (codepoint >= 0x20 &&
                (codepoint > 0xffff || font->FindGlyphNoFallback(static_cast<ImWchar>(codepoint)) == nullptr))
                return false;
            cursor += length;
        }
        return true;
    };

    constexpr std::size_t textCount = sizeof(g_Text) / sizeof(g_Text[0]);
    for (std::size_t index = 0; index < textCount; ++index)
    {
        if (!fontContainsUtf8(io.FontDefault, g_Text[index][0]))
        {
            Shutdown();
            return false;
        }
    }
#if defined(THPRAC_PORTABLE_ENABLED)
#if defined(TEST_TH06)
    const auto &sections = thprac::portable::generated::th06SectionLabels;
#else
    const auto &sections = thprac::portable::generated::th07SectionLabels;
#endif
    for (const auto &entry : sections)
    {
        if (!fontContainsUtf8(io.FontDefault, entry.zh))
        {
            Shutdown();
            return false;
        }
    }
#endif

    BeginFrame(1.0f / 60.0f);
    ImGui::SetNextWindowPos(ImVec2(16.0f, 16.0f), ImGuiCond_Always);
    ImGui::SetNextWindowSize(ImVec2(240.0f, 96.0f), ImGuiCond_Always);
    ImGui::Begin("thprac lifecycle self-test", nullptr,
                 ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse |
                     ImGuiWindowFlags_NoSavedSettings);
    ImGui::TextUnformatted("same-process ImGui frame");
    ImGui::End();
    EndFrame();

    const ImDrawData *drawData = GetDrawData();
    const bool passed = drawData != nullptr && drawData->CmdListsCount > 0 &&
                        drawData->TotalVtxCount > 0 && drawData->TotalIdxCount > 0;
    Shutdown();
    return passed;
}

bool DebugInputSamplingSelfTest()
{
    constexpr std::uint16_t direction = TH_BUTTON_DOWN;
    constexpr std::uint16_t accept = TH_BUTTON_SELECTMENU;
    const bool pulseContract =
        BuildGameInputPulse(direction | accept, 0, false, true) == (direction | accept) &&
        BuildGameInputPulse(direction | accept, direction | accept, false, true) == 0 &&
        BuildGameInputPulse(direction | accept, direction | accept, true, true) == direction &&
        BuildGameInputPulse(direction | accept, 0, false, false) == 0;
    if (!pulseContract || !Initialize())
        return false;

    // Upstream GameGuiWnd sends only directional navigation into Dear ImGui;
    // menu-level Z/X must not become widget Activate/Cancel inputs.
    g_GameButtons = direction | TH_BUTTON_SELECTMENU | TH_BUTTON_RETURNMENU;
    ApplyGameInput();
    ImGuiIO &io = ImGui::GetIO();
    const bool inputOwnershipContract =
        io.NavInputs[ImGuiNavInput_DpadDown] == 1.0f &&
        io.NavInputs[ImGuiNavInput_Activate] == 0.0f &&
        io.NavInputs[ImGuiNavInput_Cancel] == 0.0f;
    if (!inputOwnershipContract)
    {
        Shutdown();
        return false;
    }

    auto drawNavigationFrame = [](std::uint16_t pulse, bool seedFocus) {
        g_GameButtons = pulse;
        ApplyGameInput();
        BeginFrame(1.0f / 60.0f);
        ImGui::SetNextWindowPos(ImVec2(16.0f, 16.0f), ImGuiCond_Always);
        ImGui::SetNextWindowSize(ImVec2(240.0f, 180.0f), ImGuiCond_Always);
        ImGui::Begin("thprac navigation self-test", nullptr,
                     ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse |
                         ImGuiWindowFlags_NoSavedSettings);

        int focused = -1;
        for (int index = 0; index < 4; ++index)
        {
            char label[32] = {};
            std::snprintf(label, sizeof(label), "Row %d", index + 1);
            ImGui::Button(label, ImVec2(120.0f, 24.0f));
            if (index == 0 && seedFocus)
                ImGui::SetItemDefaultFocus();
            if (ImGui::IsItemFocused())
                focused = index;
        }
        ImGui::End();
        EndFrame();
        return focused;
    };

    // Dear ImGui resolves a navigation request after the current item pass,
    // so observe it on the following frame. One Gen1 Down pulse must advance
    // exactly one row, and two release frames must not continue moving.
    const int initial = drawNavigationFrame(0, true);
    const int pressFrame = drawNavigationFrame(direction, false);
    const int afterPress = drawNavigationFrame(0, false);
    const int afterRelease = drawNavigationFrame(0, false);

    g_GameButtons = 0;
    Shutdown();
    const bool navigationContract = pressFrame == 0 && afterPress == 1 && afterRelease == 1;
    if (!navigationContract)
    {
        std::fprintf(stderr,
                     "thprac nav self-test focus: initial=%d press=%d after=%d release=%d\n",
                     initial, pressFrame, afterPress, afterRelease);
    }
    return navigationContract;
}
} // namespace ThpracImGui
