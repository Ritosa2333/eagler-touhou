#include <eagler/overlay/AccountPanel.hpp>

#include <imgui.h>
#include <algorithm>

namespace eagler::overlay {

AccountForm::~AccountForm() { password.fill('\0'); }

AccountForm::Result AccountForm::Draw(bool pending, const std::string& issue) {
    Result result;
    const auto size = ImGui::GetIO().DisplaySize;
    ImGui::GetBackgroundDrawList()->AddRectFilled({0, 0}, size, IM_COL32(0, 0, 0, 144));
    ImGui::SetNextWindowPos({size.x * .5f, size.y * .5f}, ImGuiCond_Always, {.5f, .5f});
    ImGui::SetNextWindowSize({std::clamp(size.x - 12.f, 1.f, 350.f),
        std::clamp(size.y - 12.f, 1.f, 180.f)}, ImGuiCond_Always);
    ImGui::Begin("账号登录", nullptr, ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoCollapse);
    if (fresh) { ImGui::SetKeyboardFocusHere(); fresh = false; }
    const bool busy = pending || (submitted && issue.empty());
    if (!busy) submitted = false;
    const auto readOnly = busy ? ImGuiInputTextFlags_ReadOnly : 0;
    ImGui::InputText("账号或邮箱", identity.data(), identity.size(), readOnly);
    const bool enter = ImGui::InputText("密码", password.data(), password.size(), readOnly |
        ImGuiInputTextFlags_Password | ImGuiInputTextFlags_NoUndoRedo | ImGuiInputTextFlags_EnterReturnsTrue);
    if (busy) ImGui::TextUnformatted("正在登录…");
    else {
        if ((ImGui::Button("登录") || enter) && identity[0] && password[0]) {
            result.credentials = {identity.data(), password.data()};
            password.fill('\0');
            submitted = true;
        }
        ImGui::SameLine();
    }
    result.close = ImGui::Button("返回") || ImGui::IsKeyPressed(ImGui::GetKeyIndex(ImGuiKey_Escape), false);
    if (!busy && !issue.empty()) ImGui::TextWrapped("%s", issue.c_str());
    ImGui::End();
    return result;
}

}
