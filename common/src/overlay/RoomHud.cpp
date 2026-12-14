#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/ConnectionStatus.hpp>

#include <SDL3/SDL.h>

#include <algorithm>
#include <array>
#include <cfloat>
#include <chrono>
#include <cmath>
#include <utility>

namespace eagler::overlay {

std::string CompactHudText(const std::string& text, unsigned budget) {
    const char* character = text.c_str();
    unsigned used = 0;
    while (*character) {
        const char* next = character;
        const auto code = SDL_StepUTF8(&next,nullptr);
        const bool combining = (code >= 0x0300 && code <= 0x036f) || (code >= 0x3099 && code <= 0x309a) ||
            (code >= 0xfe00 && code <= 0xfe0f) || code == 0x200d;
        const bool wide = (code >= 0x1100 && code <= 0x115f) || (code >= 0x2329 && code <= 0x232a) ||
            (code >= 0x2e80 && code <= 0xa4cf && code != 0x303f) || (code >= 0xac00 && code <= 0xd7a3) ||
            (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe6f) ||
            (code >= 0xff01 && code <= 0xff60) || (code >= 0xffe0 && code <= 0xffe6) ||
            (code >= 0x1f300 && code <= 0x1faff) || (code >= 0x20000 && code <= 0x3fffd);
        used += combining ? 0 : wide ? 2 : 1;
        if (used > budget || code < 0x20) return std::string(text.c_str(),character) + "...";
        character = next;
    }
    return text;
}

namespace {
constexpr auto hudWindow = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
    ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing;
constexpr auto hudWhite = IM_COL32(245,245,249,255);
constexpr float hudLabelSize = 10.f;

}

void DrawHudText(ImDrawList& draw, ImVec2 at, float size, ImU32 color, std::string_view text,
                 const ImFont* font) {
    if (text.empty()) return;
    if (!font) font = ImGui::GetFont();
    const float stroke = std::max(1.f,std::round(size / 13.f));
    at = {std::round(at.x),std::round(at.y)};
    const auto* end = text.data() + text.size();
    constexpr int neighbors[][2]{{-1,0},{1,0},{0,-1},{0,1}};
    for (const auto& offset : neighbors)
        draw.AddText(font,size,{at.x + offset[0] * stroke,at.y + offset[1] * stroke},
            IM_COL32_BLACK,text.data(),end);
    draw.AddText(font,size,at,color,text.data(),end);
}

float DrawPeerStatus(ImDrawList& draw, ImVec2 at, float scale, const std::string& name,
                    std::optional<int> rating, const PeerHudStatus& status, const ImFont* bold) {
    const auto* regular = ImGui::GetFont();
    if (!bold) bold = regular;
    const float size = hudLabelSize * scale;
    const auto label = "[" + CompactHudText(name,12);
    const std::string rtt = status.rtt >= 0 ? std::to_string(status.rtt) + "ms" :
        status.probesUnanswered ? "超时" : "--ms";
    DrawHudText(draw,at,size,hudWhite,label,bold);
    at.x += bold->CalcTextSizeA(size,FLT_MAX,0,label.c_str()).x;
    if (rating) {
        const auto text = std::to_string(*rating);
        at.x += 3 * scale;
        DrawHudText(draw,at,size,hudWhite,text,regular);
        at.x += regular->CalcTextSizeA(size,FLT_MAX,0,text.c_str()).x;
    }
    constexpr char bracket[] = "]";
    DrawHudText(draw,at,size,hudWhite,bracket,bold);
    at.x += bold->CalcTextSizeA(size,FLT_MAX,0,bracket).x + 3 * scale;
    DrawHudText(draw,at,size,status.variation > 50 ? IM_COL32(255,88,88,255) : hudWhite,rtt,bold);
    at.x += bold->CalcTextSizeA(size,FLT_MAX,0,rtt.c_str()).x + 2 * scale;
    const auto route = "(" + status.route + ")";
    DrawHudText(draw,at,size,hudWhite,route,regular);
    return at.x + regular->CalcTextSizeA(size,FLT_MAX,0,route.c_str()).x;
}

void DrawMatchStats(ImDrawList& draw, ImVec2 at, float scale, const MatchStats& stats, const ImFont* bold) {
    if (!bold) bold = ImGui::GetFont();
    std::string loss = "--";
    if (stats.lossPermille) {
        const auto rate = *stats.lossPermille;
        loss = std::to_string(rate / 10) + "." + std::to_string(rate % 10) + "%";
    }
    const std::array fields{
        std::pair{"rb",std::to_string(stats.rollbackDepth) + "/" + std::to_string(stats.rollbackLimit)},
        std::pair{"lt",std::to_string(stats.inputDelay) + "f"},
        std::pair{"plr",std::move(loss)},
    };
    const float size = hudLabelSize * scale;
    for (const auto& [label,value] : fields) {
        DrawHudText(draw,at,size,hudWhite,label,bold);
        at.x += bold->CalcTextSizeA(size,FLT_MAX,0,label).x + 3 * scale;
        DrawHudText(draw,at,size,IM_COL32(174,196,224,255),value,bold);
        at.x += bold->CalcTextSizeA(size,FLT_MAX,0,value.c_str()).x + 7 * scale;
    }
}

namespace {
struct ChatRow { std::string_view text; float width; };

std::vector<ChatRow> layoutChatText(const ImFont& font, std::string_view text, float size, float width, size_t maxRows) {
    std::vector<ChatRow> rows;
    const auto* line = text.data();
    const auto* end = line + text.size();
    while (line < end && rows.size() < maxRows) {
        const auto* paragraphEnd = std::find(line,end,'\n');
        auto* lineEnd = paragraphEnd;
        float lineWidth = font.CalcTextSizeA(size,width + 1,0,line,paragraphEnd,&lineEnd).x;
        if (lineEnd < paragraphEnd) {
            lineEnd = font.CalcWordWrapPositionA(size / font.FontSize,line,paragraphEnd,width);
            if (lineEnd == line) SDL_StepUTF8(&lineEnd,nullptr);
            lineWidth = font.CalcTextSizeA(size,FLT_MAX,0,line,lineEnd).x;
        }
        rows.push_back({{line,static_cast<size_t>(lineEnd - line)},lineWidth});
        line = lineEnd;
        while (line < paragraphEnd && (*line == ' ' || *line == '\t')) ++line;
        if (line == paragraphEnd && line < end) ++line;
    }
    return rows;
}
}

static void drawPhraseLabel(unsigned key, std::string_view text, float scale) {
    const auto start = ImGui::GetItemRectMin(), end = ImGui::GetItemRectMax();
    const auto* font = ImGui::GetFont();
    const float size = ImGui::GetFontSize();
    const float y = start.y + (end.y - start.y - size) * .5f;
    const float keyX = start.x + 5 * scale, keyWidth = 15 * scale;
    auto* draw = ImGui::GetWindowDrawList();
    draw->AddRectFilled({keyX,y - scale},{keyX + keyWidth,y + size + scale},IM_COL32(0,0,0,58),3 * scale);
    const char digit = static_cast<char>('0' + key);
    const float digitWidth = font->CalcTextSizeA(size,FLT_MAX,0,&digit,&digit + 1).x;
    draw->AddText(font,size,{keyX + (keyWidth - digitWidth) * .5f,y},IM_COL32(217,229,244,255),
        &digit,&digit + 1);

    const float textX = keyX + keyWidth + 5 * scale, textRight = end.x - 4 * scale;
    if (textRight <= textX || text.empty()) return;
    const auto* begin = text.data();
    const auto* textEnd = begin + text.size();
    const auto color = ImGui::GetColorU32(ImGuiCol_Text);
    draw->PushClipRect({textX,start.y},{textRight,end.y},true);
    if (font->CalcTextSizeA(size,FLT_MAX,0,begin,textEnd).x <= textRight - textX) {
        draw->AddText(font,size,{textX,y},color,begin,textEnd);
    } else {
        const float dotsWidth = font->CalcTextSizeA(size,FLT_MAX,0,"...").x;
        const char* cut = begin;
        const auto width = font->CalcTextSizeA(size,std::max(0.f,textRight - textX - dotsWidth),0,begin,textEnd,&cut).x;
        if (cut != begin) draw->AddText(font,size,{textX,y},color,begin,cut);
        draw->AddText(font,size,{textX + width,y},color,"...");
    }
    draw->PopClipRect();
}

ChatComposer::Action ChatComposer::Draw(float width, float scale, bool canSend, unsigned count,
                                        std::string_view (*phrase)(unsigned)) {
    Action result;
    const unsigned pages = (count + slots - 1) / slots;
    const bool favorites = !page;
    const auto selected = ImGui::GetStyle().Colors[ImGuiCol_ButtonHovered];
    if (favorites) ImGui::PushStyleColor(ImGuiCol_Button,selected);
    if (ImGui::SmallButton("常用")) page = 0;
    if (favorites) ImGui::PopStyleColor();
    ImGui::SameLine();
    if (!favorites) ImGui::PushStyleColor(ImGuiCol_Button,selected);
    const bool all = ImGui::SmallButton("全部");
    if (!favorites) ImGui::PopStyleColor();
    if (all && !page) page = 1;
    if (page) {
        ImGui::SameLine();
        if (ImGui::SmallButton("<") && page > 1) --page;
        ImGui::SameLine();
        ImGui::Text("%u / %u",page,pages);
        ImGui::SameLine();
        if (ImGui::SmallButton(">") && page < pages) ++page;
    }
    ImGui::SameLine(width - ImGui::GetStyle().WindowPadding.x - ImGui::CalcTextSize("回房").x -
        2 * ImGui::GetStyle().FramePadding.x);
    if (ImGui::SmallButton("回房")) result.returnToRoom = true;
    const float cellWidth = (width - 22 * scale) / 3;
    for (unsigned slot = 0; slot < slots; ++slot) {
        const auto index = Index(slot);
        if (index >= count) break;
        if (slot % 3) ImGui::SameLine();
        const auto label = phrase(index);
        ImGui::PushID(static_cast<int>(slot));
        if (ImGui::Button("##phrase",{cellWidth,27 * scale})) result.slot = static_cast<int>(slot);
        if (!slot) ImGui::SetItemDefaultFocus();
        drawPhraseLabel(slot + 1,label,scale);
        if (ImGui::IsItemHovered()) ImGui::SetTooltip("%.*s",static_cast<int>(label.size()),label.data());
        ImGui::PopID();
    }
    if (canSend) {
        ImGui::SetNextItemWidth(-50 * scale);
        const bool submitted = ImGui::InputTextWithHint("##hud-message","输入消息",draft.data(),draft.size(),
            ImGuiInputTextFlags_EnterReturnsTrue);
        editing = ImGui::IsItemActive();
        ImGui::SameLine();
        if ((ImGui::SmallButton("发送") || submitted) && draft[0]) {
            result.text = draft.data();
            draft.fill(0);
        }
    } else {
        editing = false;
        ImGui::TextDisabled("登录后可自由发言");
    }
    return result;
}

ChatHudHitboxes ChatHud::Draw(const HudRect& canvas, float right, float bottom, float scale,
                           const std::vector<ChatHudMessage>& messages, const ImFont* font, bool expanded,
                           const Picker& drawPicker) {
    if (!font) font = ImGui::GetFont();
    ChatHudHitboxes hit;
    const float textSize = 13 * scale, padX = 8 * scale;
    const float senderSize = hudLabelSize * scale;
    const float pickerWidth = 282 * scale, maxWidth = 216 * scale;
    const auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count();
    struct ChatBlock {
        std::string sender;
        std::string_view text;
        float senderWidth;
        std::vector<ChatRow> rows;
    };
    const float scrollWidth = 11 * scale;
    const float scrollReserve = expanded ? scrollWidth + 4 * scale : 0.f;
    std::vector<ChatBlock> blocks;
    float width = (expanded ? 112 : 84) * scale;
    for (auto line = messages.rbegin(); line != messages.rend(); ++line) {
        if (!expanded && (blocks.size() == 5 || (line->expiresAt && line->expiresAt <= now))) break;
        auto sender = CompactHudText(line->sender,24);
        const float senderWidth = font->CalcTextSizeA(senderSize,FLT_MAX,0,sender.c_str()).x;
        const float messageWidth = font->CalcTextSizeA(textSize,maxWidth,0,line->text.c_str()).x;
        const float entryWidth = 2 * padX + 2 * scale + scrollReserve + std::max(senderWidth,messageWidth);
        width = std::min(maxWidth,std::max(width,entryWidth));
        blocks.push_back({std::move(sender),line->text,senderWidth,{}});
    }
    const float viewportLimit = 132 * scale;
    const float gap = 3 * scale;
    const float textWidth = width - 2 * padX - scrollReserve;
    float logHeight = 0;
    size_t fitted = 0;
    for (auto& block : blocks) {
        const float remaining = viewportLimit - logHeight - senderSize - scale - gap;
        if (!expanded && remaining < textSize) break;
        const size_t maxRows = expanded ? block.text.size() : static_cast<size_t>(remaining / textSize);
        block.rows = layoutChatText(*font,block.text,textSize,textWidth,maxRows);
        logHeight += senderSize + scale + block.rows.size() * textSize + gap;
        ++fitted;
    }
    blocks.resize(fitted);
    const float historyHeight = std::min(logHeight,viewportLimit);
    const float topPad = (historyHeight > 0 ? 4 : 1) * scale;
    const float headerHeight = 14 * scale;
    const float frameHeight = topPad + historyHeight + headerHeight + scale;

    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding,{padX,scale});
    ImGui::PushStyleVar(ImGuiStyleVar_WindowMinSize,{0,0});
    ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing,{4 * scale,2 * scale});
    ImGui::SetNextWindowPos({right - width,bottom - frameHeight});
    ImGui::SetNextWindowSize({width,frameHeight});
    ImGui::Begin("##hud-chat",nullptr,hudWindow | ImGuiWindowFlags_NoBackground);
    auto* draw = ImGui::GetWindowDrawList();
    const auto pos = ImGui::GetWindowPos();
    const ImVec2 start{pos.x + padX,pos.y + topPad};
    const ImVec2 header{start.x,start.y + historyHeight};
    const float hintSize = 11 * scale;
    const float hintX = pos.x + width - 6 * scale - font->CalcTextSizeA(hintSize,FLT_MAX,0,"[Alt]").x;
    const float titleX = hintX - 4 * scale - font->CalcTextSizeA(textSize,FLT_MAX,0,"Chat").x;
    const float lineX = std::floor(pos.x + 3 * scale) + .5f;
    // A flush edge includes the outer stroke. Keep its centre inside the canvas.
    const float endX = std::floor(right == canvas.max.x ? right - 1.5f * scale : pos.x + width - 3 * scale) + .5f;
    const float hookY = std::floor(bottom == canvas.max.y ? bottom - 1.5f * scale : header.y + 11 * scale) + .5f;
    const float borderY = std::floor(pos.y + 2 * scale) + .5f;
    const ImVec2 frame[]{{lineX + 4 * scale,hookY},{lineX + scale,hookY},
        {lineX,hookY - scale},{lineX,borderY + scale},{lineX + scale,borderY},
        {endX - scale,borderY},{endX,borderY + scale},{endX,hookY - scale},
        {endX - scale,hookY},{endX - 4 * scale,hookY}};
    // The outside stroke extends beyond the window's text clipping rectangle.
    draw->PushClipRect(canvas.min,canvas.max,false);
    draw->AddRectFilled({lineX,borderY},{endX,hookY},IM_COL32(8,9,13,66));
    draw->AddPolyline(frame,IM_ARRAYSIZE(frame),IM_COL32(37,24,29,255),ImDrawFlags_None,3 * scale);
    draw->AddPolyline(frame,IM_ARRAYSIZE(frame),IM_COL32(231,195,185,255),ImDrawFlags_None,std::max(1.f,scale));
    draw->PopClipRect();

    const auto drawLog = [&](ImDrawList& log, float y, float rightEdge) {
        for (auto block = blocks.rbegin(); block != blocks.rend(); ++block) {
            DrawHudText(log,{rightEdge - block->senderWidth,y},senderSize,hudWhite,block->sender,font);
            y += senderSize + scale;
            for (const auto& row : block->rows) {
                DrawHudText(log,{rightEdge - row.width,y},textSize,IM_COL32(239,192,138,255),row.text,font);
                y += textSize;
            }
            y += gap;
        }
    };
    if (expanded && historyHeight > 0) {
        const float scrollMax = logHeight - historyHeight;
        float thumb = scrollMax - std::clamp(chatScroll,0.f,scrollMax);
        bool movedThumb = false;
        if (scrollMax > 0) {
            ImGui::SetCursorScreenPos(start);
            ImGui::PushStyleVar(ImGuiStyleVar_GrabMinSize,historyHeight * historyHeight / logHeight);
            ImGui::PushStyleColor(ImGuiCol_FrameBg,IM_COL32(32,33,39,219));
            ImGui::PushStyleColor(ImGuiCol_FrameBgHovered,IM_COL32(45,47,55,235));
            ImGui::PushStyleColor(ImGuiCol_FrameBgActive,IM_COL32(45,47,55,235));
            ImGui::PushStyleColor(ImGuiCol_SliderGrab,IM_COL32(174,151,143,255));
            ImGui::PushStyleColor(ImGuiCol_SliderGrabActive,IM_COL32(231,195,185,255));
            movedThumb = ImGui::VSliderFloat("##history-scroll",{scrollWidth,historyHeight},&thumb,0,scrollMax,"");
            ImGui::PopStyleColor(5);
            ImGui::PopStyleVar();
        }
        ImGui::SetCursorScreenPos({start.x + scrollReserve,start.y});
        ImGui::BeginChild("##history",{textWidth,historyHeight},false,ImGuiWindowFlags_NoScrollbar);
        hit.history = {start,{start.x + scrollReserve + textWidth,start.y + historyHeight}};
        const float currentScroll = ImGui::GetScrollY();
        const bool follow = ImGui::IsWindowAppearing() || currentScroll >= ImGui::GetScrollMaxY() - scale;
        drawLog(*ImGui::GetWindowDrawList(),ImGui::GetCursorScreenPos().y,start.x + scrollReserve + textWidth);
        ImGui::Dummy({0,logHeight});
        if (movedThumb) ImGui::SetScrollY(scrollMax - thumb);
        else if (follow) ImGui::SetScrollHereY(1.f);
        chatScroll = movedThumb ? scrollMax - thumb : currentScroll;
        ImGui::EndChild();
    } else {
        drawLog(*draw,start.y,start.x + textWidth);
    }
    ImGui::SetCursorScreenPos(header);
    const bool pressed = ImGui::InvisibleButton("Chat [Alt]",{width - 2 * padX,headerHeight});
    hit.toggle = {{pos.x,header.y},{pos.x + width,bottom}};
    DrawHudText(*draw,{titleX,header.y},textSize,ImGui::IsItemHovered() ? hudWhite :
        IM_COL32(248,223,218,255),"Chat",font);
    DrawHudText(*draw,{hintX,header.y + scale},hintSize,IM_COL32(207,194,190,255),"[Alt]",font);
    ImGui::End();
    ImGui::PopStyleVar(3);

    if (expanded && drawPicker) {
        hit.picker = DrawPicker("##hud-chat-picker",{right,pos.y - 3 * scale},true,pickerWidth,scale,drawPicker);
    }
    hit.togglePressed = pressed;
    return hit;
}

HudRect ChatHud::DrawPicker(const char* id, ImVec2 bottom, bool alignRight, float pickerWidth,
                            float scale, const Picker& drawPicker) {
    const float padX = 8 * scale;
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding,{padX,5 * scale});
    ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing,{4 * scale,4 * scale});
    ImGui::PushStyleVar(ImGuiStyleVar_FrameRounding,2 * scale);
    ImGui::PushStyleColor(ImGuiCol_WindowBg,ImVec4(.07f,.08f,.10f,.90f));
    ImGui::PushStyleColor(ImGuiCol_Button,ImVec4(.23f,.26f,.31f,1.f));
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered,ImVec4(.35f,.38f,.43f,1.f));
    ImGui::PushStyleColor(ImGuiCol_ButtonActive,ImVec4(.42f,.45f,.51f,1.f));
    ImGui::PushStyleColor(ImGuiCol_FrameBg,ImVec4(.16f,.19f,.23f,1.f));
    ImGui::SetNextWindowPos(bottom,ImGuiCond_Always,{alignRight ? 1.f : 0.f,1});
    ImGui::SetNextWindowSize({pickerWidth,0});
    auto flags = hudWindow | ImGuiWindowFlags_AlwaysAutoResize;
    if (ImGui::GetIO().ConfigFlags & ImGuiConfigFlags_NavEnableGamepad)
        flags &= ~(ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing);
    ImGui::Begin(id,nullptr,flags);
    ImGui::SetWindowFontScale(.74f * scale);
    drawPicker(pickerWidth,scale);
    const auto picker = ImGui::GetWindowPos();
    const auto size = ImGui::GetWindowSize();
    const HudRect bounds = {picker,{picker.x + size.x,picker.y + size.y}};
    ImGui::End();
    ImGui::PopStyleColor(5);
    ImGui::PopStyleVar(3);
    return bounds;
}

} // namespace eagler::overlay
