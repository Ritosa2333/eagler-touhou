#include "thprac_games.h"
#include "thprac_launcher_tools.h"
#include <imgui_internal.h>
#include <cassert>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <string>

namespace THPrac {
extern bool g_record_key_aps;
extern std::vector<uint16_t> g_recorded_keys;
extern uint32_t g_key_mask[];
}

void menuCases()
{
    using namespace THPrac;
    auto& io = ImGui::GetIO();
    io.DisplaySize = ImVec2(640, 480);
    io.DeltaTime = 1.0f / 60.0f;
    io.IniFilename = nullptr;
    for (int locale = 0; locale < 3; ++locale) io.Fonts->AddFontDefault();
    unsigned char* pixels;
    int width, height;
    io.Fonts->GetTexDataAsRGBA32(&pixels, &width, &height);
    THPrac::Gui::LocaleSet(THPrac::Gui::LOCALE_EN_US);
    THPrac::Gui::GuiHotKey hotkey("Enemy Invincible", "U", 'U');
    ImVec2 target;
    for (int frame = 0; frame < 12; ++frame)
    {
        io.MousePos = frame >= 2 ? target : ImVec2(-100, -100);
        io.MouseDown[0] = frame == 2 || frame == 7;
        ImGui::NewFrame();
        ImGui::SetNextWindowPos(ImVec2(10, 10), ImGuiCond_Always);
        ImGui::Begin("Mod Menu", nullptr, ImGuiWindowFlags_AlwaysAutoResize);
        const int colors = GImGui->ColorStack.Size;
        const int flags = GImGui->ItemFlagsStack.Size;
        hotkey();
        assert(GImGui->ColorStack.Size == colors);
        assert(GImGui->ItemFlagsStack.Size == flags);
        const auto lo = ImGui::GetItemRectMin(), hi = ImGui::GetItemRectMax();
        target = ImVec2((lo.x + hi.x) * .5f, (lo.y + hi.y) * .5f);
        assert(hi.x > lo.x && hi.y > lo.y);
        if (frame == 3) assert(*hotkey);
        if (frame == 8) assert(!*hotkey);
        ImGui::End();
        ImGui::Render();
        assert(ImGui::GetDrawData()->Valid);
    }
    THGuiTestReactionTest reaction;
    for (int locale = 0; locale < 3; ++locale)
    {
        reaction.Reset();
        ImGui::NewFrame();
        ImGui::Begin("Reaction test");
        THPrac::Gui::LocaleSet(static_cast<THPrac::Gui::locale_t>(locale));
        assert(reaction.GuiUpdate(true));
        ImGui::End();
        ImGui::Render();
        assert(ImGui::GetDrawData()->Valid);
    }
    std::puts("TH07 native reaction cold-open/reset/locales draw PASS");
    g_record_key_aps = true;
    ClearKeyRecord();
    RecordKey(7, 0);
    RecordKey(7, 0x11);
    assert(g_recorded_keys.back() == 0x11 && !g_key_mask[6]);
    assert(GetKeyAPS().back() == 2);
    RecordKey(7, 0x11);
    assert(GetKeyAPS().back() == 2);
    RecordKey(7, 0);
    assert(GetKeyAPS().back() == 4);
    for (int tick = 0; tick < 62; ++tick) RecordKey(7, 0);
    assert(GetKeyAPS().back() == 0);
    assert(!std::filesystem::exists("APS.csv"));
    SaveKeyRecorded();
    std::ifstream csv("APS.csv");
    std::string row;
    assert(std::getline(csv, row));
    if (row.ends_with('\r')) row.pop_back();
    assert(row == "frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift");
    assert(std::getline(csv, row) && std::getline(csv, row));
    assert(row.starts_with("2,2,O,-,-,-,O,-,-,-,-,-"));
    ImGui::NewFrame();
    KeysHUD(7, ImVec2(1280, 0), ImVec2(833, 0), KeyRectStyle{}, true, false);
    ImGui::Render();
    assert(ImGui::GetDrawData()->Valid && ImGui::GetDrawData()->TotalVtxCount > 0);
    ClearKeyRecord();
    assert(g_recorded_keys.empty() && GetKeyAPS().empty());
    g_record_key_aps = false;
}
