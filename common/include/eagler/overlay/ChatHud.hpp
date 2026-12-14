#pragma once

#include <imgui.h>

#include <array>
#include <cstdint>
#include <functional>
#include <string>
#include <string_view>
#include <vector>

namespace eagler::overlay {

struct HudRect {
    ImVec2 min{}, max{};
    bool Contains(float x, float y) const {
        return x >= min.x && x < max.x && y >= min.y && y < max.y;
    }
};

struct ChatHudMessage {
    std::string sender, text;
    std::int64_t expiresAt = 0;
};

struct ChatHudHitboxes {
    HudRect toggle, history, picker;
    bool togglePressed = false;
};

std::string CompactHudText(const std::string& text, unsigned budget);
void DrawHudText(ImDrawList& draw, ImVec2 at, float size, ImU32 color, std::string_view text,
                 const ImFont* font = nullptr);

class ChatComposer {
public:
    static constexpr unsigned slots = 9;
    struct Action {
        bool returnToRoom = false;
        int slot = -1;
        std::string text;
    };
    Action Draw(float width, float scale, bool canSend, unsigned count,
                std::string_view (*label)(unsigned));
    unsigned Index(unsigned slot) const { return (page ? page - 1 : 0) * slots + slot; }
    bool editing = false;
    unsigned page = 0;
private:
    std::array<char,2001> draft{};
};

class ChatHud {
public:
    static constexpr float coopRight = 2, coopBottom = 20;
    using Picker = std::function<void(float width, float scale)>;
    ChatHudHitboxes Draw(const HudRect& canvas, float right, float bottom, float scale,
                         const std::vector<ChatHudMessage>& messages, const ImFont* font,
                         bool expanded, const Picker& drawPicker = {});
    static HudRect DrawPicker(const char* id, ImVec2 bottom, bool alignRight, float width,
                              float scale, const Picker& drawPicker);
    void ResetScroll() { chatScroll = 0; }

private:
    float chatScroll = 0;
};

} // namespace eagler::overlay
