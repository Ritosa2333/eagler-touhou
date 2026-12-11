#include "DesktopOverlay.hpp"
#include "RoomLobby.hpp"
#include <imgui.h>
#include <SDL3/SDL.h>
#if TH09_NATIVE_ROOM_TEST
#include <GLES3/gl3.h>
#endif
#include "Th09QuickChat.hpp"

#include <eagler/overlay/AccountPanel.hpp>
#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#include "../web/cpp/sdl/RuntimePath.hpp"
#include "Host.hpp"

#include <algorithm>
#include <array>
#include <vector>
#include <chrono>
#include <cfloat>
#include <cmath>
#include <filesystem>
#include <optional>
#include <string_view>
#include <utility>
#if TH09_NATIVE_ROOM_TEST
#include <fstream>
#endif

namespace Th09Overlay {
namespace {
using Json = nlohmann::json;

SDL_Window* owner = nullptr;
using th09::desktop::room_lobby;
eagler::overlay::SdlImGuiOverlay lobbyGui;
std::optional<eagler::overlay::AccountForm> accountForm;
std::array<char,9> roomCode{};
std::array<char,6> directPortInput{"10800"};
std::array<char,22> directAddress{};
std::array<char,641> chatInput{};
bool closeLobbyRequested = false;
Json snapshot;
RoomPhase phase = RoomPhase::idle;
std::string issue, build, generation;
ConnectionStatus connectionStatus;
std::optional<MatchStats> matchStats;
using ChatLine = eagler::overlay::ChatHudMessage;
std::vector<ChatLine> gameChat;
bool editingChat = false, pointerPressed = false;
std::array<char,2001> hudDraft{};
using Bounds = eagler::overlay::HudRect;
Bounds canvas, chatPanel, chatHistory, switchButton, chatToggle;
std::optional<SDL_FingerID> chatFinger;
eagler::overlay::ChatHud gameChatHud;
enum class ChatPlacement { outsidePlayfield, overGauge };
constexpr ChatPlacement defaultChatPlacement = ChatPlacement::outsidePlayfield;

constexpr int chatBottomMargin(ChatPlacement placement) {
    return placement == ChatPlacement::outsidePlayfield ? 0 : 13;
}

struct HudMargins { int left = 16, chatRight = 14, chatBottom = chatBottomMargin(defaultChatPlacement), bottom = 14; };
#if TH09_NATIVE_ROOM_TEST
struct Preview {
    bool enabled = false, controls = true, editing = false;
    std::array<char,256> name{"花映塚试玩玩家"};
    int whr = 1111, route = 0, rtt = 11, variation = 8;
    MatchStats stats{2,8,1,1};
    ChatPlacement chatPlacement = defaultChatPlacement;
    HudMargins margins;
    std::vector<ChatLine> messages;
    Bounds panel;
};
Preview preview;
constexpr const char* previewRoutes[]{"nat4","UDP","direct","Swarm","TURN"};
#endif

bool previewEnabled() {
#if TH09_NATIVE_ROOM_TEST
    return preview.enabled;
#else
    return false;
#endif
}
std::string routeSwitchText;
std::string directPort;
bool directPage = false;
constexpr std::array<const char*, 4> startupRouteLabels{"自动", "直连 / NAT4", "Swarm", "TURN"};
unsigned completed = 0, total = 0;
constexpr unsigned phrasesPerPage = 9;
unsigned phrasePage = 0;
bool visible = false, recovering = false, escapeAvailable = false;
bool escapeRequest = false, returnRequest = false, cursorWasVisible = false;
bool cursorOwned = false, routeSwitchAvailable = false, routeSwitchRequest = false;
bool rendered = false;

std::string environment(const char* name) {
    if (const auto* value = SDL_getenv(name)) return value;
    return {};
}

template<class T>
T field(const Json& object, const char* key, T fallback) {
    if (!object.is_object()) return fallback;
    const auto value = object.find(key);
    if (value == object.end()) return fallback;
    try { return value->get<T>(); }
    catch (const Json::exception&) { return fallback; }
}

bool validId(std::string_view value, std::string_view chars, size_t minimum, size_t maximum) {
    return value.size() >= minimum && value.size() <= maximum && value.find_first_not_of(chars) == std::string::npos;
}

bool gameOwnsInput() {
    return phase == RoomPhase::selection || phase == RoomPhase::playing ||
        phase == RoomPhase::spectating || phase == RoomPhase::results;
}

bool roomChatAvailable() { return !directPage && (gameOwnsInput() || previewEnabled()); }


void updateCursor() {
    const bool needed = visible || routeSwitchAvailable
#if TH09_NATIVE_ROOM_TEST
        || (preview.enabled && preview.controls)
#endif
        ;
    if (needed == cursorOwned) return;
    cursorOwned = needed;
    if (needed) {
        cursorWasVisible = SDL_CursorVisible();
        SDL_ShowCursor();
    } else if (!cursorWasVisible) SDL_HideCursor();
}

void hide() {
    if (!visible) return;
    accountForm.reset();
    lobbyGui.SuspendInput();
    visible = false;
    editingChat = false;
    chatPanel = chatHistory = {};
    gameChatHud.ResetScroll();
    chatFinger.reset();
    updateCursor();
    SDL_StopTextInput(owner);
}

void toggleChat() {
    if (visible) hide();
    else ShowLobby();
}

bool hitChatToggle(float x, float y, bool touch = false) {
    if (!roomChatAvailable() || chatToggle.max.y <= chatToggle.min.y) return false;
    if (!touch) return chatToggle.Contains(x,y);
    const float pad = std::max(0.f,(44.f - (chatToggle.max.x - chatToggle.min.x)) * .5f);
    const float top = visible ? chatToggle.min.y : std::max(canvas.min.y,chatToggle.max.y - 30.f);
    return x >= chatToggle.min.x - pad && x < chatToggle.max.x + pad && y >= top && y < chatToggle.max.y;
}

const Json& room() {
    static const Json empty;
    const auto value = snapshot.is_object() ? snapshot.find("room") : snapshot.end();
    return value == snapshot.end() ? empty : *value;
}

const Json& seats(const Json& current) {
    static const Json empty = Json::array();
    if (!current.is_object()) return empty;
    const auto found = current.find("seats");
    return found != current.end() && found->is_array() ? *found : empty;
}

int seatOf(const Json& current) { return room_lobby().LocalSeat(current); }

void send(Json message) { room_lobby().Send(std::move(message)); }

std::string phraseText(const std::string& id) {
    const auto& items = th09::desktop::quickPhrases;
    const auto match = std::find_if(items.begin(),items.end(),[&](const auto& entry) { return entry.id == id; });
    return match == items.end() ? id : std::string(match->text);
}

void sendPhrase(const std::string& id) {
    send({{"type","quick-chat"},{"phrase",id},{"serial",field(room(),"startSerial",0u)}});
}

void updateGameChat() {
    gameChat.clear();
    if (directPage || !gameOwnsInput() || !snapshot.contains("chat")) return;
    const auto& messages = snapshot["chat"];
    if (!messages.is_array()) return;
    const auto& roster = seats(room());
    for (const auto& item : messages) {
        const auto type = field(item,"type",std::string{});
        if (type != "quick-chat" && type != "free-chat") continue;
        const auto until = field(item,"receivedAt",std::int64_t(0)) + 10000;
        auto text = field(item,"text",phraseText(field(item,"phrase",std::string{})));
        if (text.empty()) continue;
        const auto side = field(item,"seat",-1);
        auto name = field(item,"name",std::string{});
        if (name.empty() && side >= 0 && static_cast<size_t>(side) < roster.size())
            name = field(roster[side],"name",std::string{});
        if (name.empty()) name = field(item,"spectator",false) ? "旁观" :
            (side >= 0 ? "P" + std::to_string(side + 1) : "玩家");
        gameChat.push_back({std::move(name),std::move(text),until});
    }
}

constexpr unsigned phrasePages = (th09::desktop::quickPhrases.size() + phrasesPerPage - 1) / phrasesPerPage;

unsigned phraseIndex(unsigned slot) {
    return (phrasePage ? phrasePage - 1 : 0) * phrasesPerPage + slot;
}

void choosePhrase(unsigned slot) {
    const auto index = phraseIndex(slot);
    if (index >= th09::desktop::quickPhrases.size()) return;
    const auto& phrase = th09::desktop::quickPhrases[index];
#if TH09_NATIVE_ROOM_TEST
    if (preview.enabled) {
        if (preview.messages.size() == 5) preview.messages.erase(preview.messages.begin());
        preview.messages.push_back({preview.name.data(),std::string(phrase.text)});
        return;
    }
#endif
    sendPhrase(std::string(phrase.id));
}

constexpr auto hudWindow = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
    ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing;
constexpr auto hudWhite = IM_COL32(245,245,249,255);
constexpr float hudLabelSize = 10.f;

void drawConnection(ImDrawList& draw, float left, float bottom, float scale) {
    auto status = connectionStatus;
    std::string name;
    std::optional<int> whr;
#if TH09_NATIVE_ROOM_TEST
    if (preview.enabled) {
        status = {previewRoutes[preview.route],2,preview.rtt,preview.variation,false};
        name = preview.name.data();
        if (preview.whr >= 0) whr = preview.whr;
    } else
#endif
    {
        if (!status.route || !status.player) return;
        const auto& roster = seats(room());
        const auto side = status.player - 1;
        if (side < roster.size()) {
            const auto& player = roster[side];
            name = field(player,"name",std::string{});
            const auto username = field(field(player,"profile",Json{}),"username",std::string{});
            if (snapshot.contains("ratings") && snapshot["ratings"].contains(username))
                whr = field(snapshot["ratings"],username.c_str(),0);
        }
        if (name.empty()) name = "P" + std::to_string(status.player);
    }
    const auto label = "[" + eagler::overlay::CompactHudText(name,12);
    const std::string rtt = status.rtt >= 0 ? std::to_string(status.rtt) + "ms" :
        status.probesUnanswered ? "超时" : "--ms";
    const float size = hudLabelSize * scale;
    const float y = bottom + 2 * scale;
    const auto* font = lobbyGui.BoldFont();
    if (!font) font = ImGui::GetFont();
    const auto* regular = ImGui::GetFont();
    eagler::overlay::DrawHudText(draw,{left,y},size,hudWhite,label,font);
    float identityEnd = left + font->CalcTextSizeA(size,FLT_MAX,0,label.c_str()).x;
    if (whr) {
        const auto rating = std::to_string(*whr);
        const float ratingX = identityEnd + 3 * scale;
        eagler::overlay::DrawHudText(draw,{ratingX,y},size,hudWhite,rating,regular);
        identityEnd = ratingX + regular->CalcTextSizeA(size,FLT_MAX,0,rating.c_str()).x;
    }
    constexpr char bracket[] = "]";
    eagler::overlay::DrawHudText(draw,{identityEnd,y},size,hudWhite,bracket,font);
    const float rttX = identityEnd + font->CalcTextSizeA(size,FLT_MAX,0,bracket).x + 10 * scale;
    eagler::overlay::DrawHudText(draw,{rttX,y},size,status.variation > 50 ? IM_COL32(255,88,88,255) : hudWhite,rtt,font);
    const float routeX = rttX + font->CalcTextSizeA(size,FLT_MAX,0,rtt.c_str()).x + 2 * scale;
    const auto route = "(" + std::string(status.route) + ")";
    eagler::overlay::DrawHudText(draw,{routeX,y},size,hudWhite,route,regular);
}

void drawMatchStats(ImDrawList& draw, float left, float scale) {
    const auto stats =
#if TH09_NATIVE_ROOM_TEST
        preview.enabled ? std::optional<MatchStats>(preview.stats) :
#endif
        matchStats;
    if (!stats) return;
    std::string loss = "--";
    if (stats->lossPermille) {
        const auto rate = *stats->lossPermille;
        loss = std::to_string(rate / 10) + "." + std::to_string(rate % 10) + "%";
    }
    const std::array fields{
        std::pair{"rb",std::to_string(stats->rollbackDepth) + "/" + std::to_string(stats->rollbackLimit)},
        std::pair{"lt",std::to_string(stats->inputDelay) + "f"},
        std::pair{"plr",std::move(loss)},
    };
    constexpr auto valueColor = IM_COL32(174,196,224,255);
    const float size = hudLabelSize * scale, y = canvas.min.y + scale;
    const auto* font = lobbyGui.BoldFont();
    if (!font) font = ImGui::GetFont();
    float x = left;
    for (const auto& [label,value] : fields) {
        eagler::overlay::DrawHudText(draw,{x,y},size,hudWhite,label,font);
        x += font->CalcTextSizeA(size,FLT_MAX,0,label).x + 3 * scale;
        eagler::overlay::DrawHudText(draw,{x,y},size,valueColor,value,font);
        x += font->CalcTextSizeA(size,FLT_MAX,0,value.c_str()).x + 7 * scale;
    }
}

void drawPhraseLabel(unsigned key, std::string_view text, float scale) {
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

void drawChatPicker(float width, float scale) {
    const bool favorites = !phrasePage;
    const auto selected = ImGui::GetStyle().Colors[ImGuiCol_ButtonHovered];
    if (favorites) ImGui::PushStyleColor(ImGuiCol_Button,selected);
    if (ImGui::SmallButton("常用")) phrasePage = 0;
    if (favorites) ImGui::PopStyleColor();
    ImGui::SameLine();
    if (!favorites) ImGui::PushStyleColor(ImGuiCol_Button,selected);
    const bool all = ImGui::SmallButton("全部");
    if (!favorites) ImGui::PopStyleColor();
    if (all && !phrasePage) phrasePage = 1;
    if (phrasePage) {
        ImGui::SameLine();
        if (ImGui::SmallButton("<") && phrasePage > 1) --phrasePage;
        ImGui::SameLine();
        ImGui::Text("%u / %u",phrasePage,phrasePages);
        ImGui::SameLine();
        if (ImGui::SmallButton(">") && phrasePage < phrasePages) ++phrasePage;
    }
    ImGui::SameLine(width - ImGui::GetStyle().WindowPadding.x - ImGui::CalcTextSize("回房").x -
        2 * ImGui::GetStyle().FramePadding.x);
    if (ImGui::SmallButton("回房")) returnRequest = true;
    const float cellWidth = (width - 22 * scale) / 3;
    for (unsigned slot = 0; slot < phrasesPerPage; ++slot) {
        const auto index = phraseIndex(slot);
        if (index >= th09::desktop::quickPhrases.size()) break;
        if (slot % 3) ImGui::SameLine();
        const auto label = th09::desktop::quickPhrases[index].text;
        ImGui::PushID(static_cast<int>(slot));
        if (ImGui::Button("##phrase",{cellWidth,27 * scale})) choosePhrase(slot);
        drawPhraseLabel(slot + 1,label,scale);
        if (ImGui::IsItemHovered()) ImGui::SetTooltip("%.*s",static_cast<int>(label.size()),label.data());
        ImGui::PopID();
    }
    if (field(snapshot,"registered",false) || previewEnabled()) {
        ImGui::SetNextItemWidth(-50 * scale);
        const bool submitted = ImGui::InputTextWithHint("##hud-message","输入消息",hudDraft.data(),hudDraft.size(),
            ImGuiInputTextFlags_EnterReturnsTrue);
        editingChat = ImGui::IsItemActive();
        ImGui::SameLine();
        if ((ImGui::SmallButton("发送") || submitted) && hudDraft[0]) {
#if TH09_NATIVE_ROOM_TEST
            if (preview.enabled) {
                if (preview.messages.size() == 5) preview.messages.erase(preview.messages.begin());
                preview.messages.push_back({preview.name.data(),hudDraft.data()});
            } else
#endif
                send({{"type","free-chat"},{"text",hudDraft.data()},{"serial",field(room(),"startSerial",0u)}});
            hudDraft.fill('\0');
        }
    } else {
        editingChat = false;
        ImGui::TextDisabled("登录后可自由发言");
    }
}

void drawChatHud(float right, float bottom, float scale) {
    if (!roomChatAvailable()) {
        if (visible && directPage && gameOwnsInput()) {
            ImGui::SetNextWindowPos({canvas.max.x - 16 * scale,canvas.min.y + 2 * scale},ImGuiCond_Always,{1,0});
            ImGui::Begin("##hud-direct",nullptr,hudWindow | ImGuiWindowFlags_AlwaysAutoResize);
            ImGui::SetWindowFontScale(.74f * scale);
            if (ImGui::SmallButton("结束直连")) returnRequest = true;
            const auto pos = ImGui::GetWindowPos(), size = ImGui::GetWindowSize();
            chatPanel = {pos,{pos.x + size.x,pos.y + size.y}};
            ImGui::End();
        }
        return;
    }

    const auto& messages =
#if TH09_NATIVE_ROOM_TEST
        preview.enabled ? preview.messages :
#endif
        gameChat;
    const auto* font = lobbyGui.BoldFont();
    if (!font) font = ImGui::GetFont();
    const auto hit = gameChatHud.Draw(canvas,right,bottom,scale,messages,font,visible,drawChatPicker);
    chatToggle = hit.toggle;
    chatHistory = hit.history;
    chatPanel = hit.picker;
    if (hit.togglePressed) toggleChat();
}

#if TH09_NATIVE_ROOM_TEST
void drawPreviewControls(float scale) {
    preview.panel = {};
    if (!preview.enabled || !preview.controls) return;
    ImGui::SetNextWindowPos({canvas.min.x + 16 * scale,canvas.min.y + 38 * scale},ImGuiCond_FirstUseEver);
    ImGui::SetNextWindowSize({258 * scale,0});
    ImGui::Begin("浮层调试  F8",nullptr,ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoSavedSettings);
    ImGui::SetWindowFontScale(.78f * scale);
    ImGui::SetNextItemWidth(145 * scale);
    ImGui::InputText("昵称",preview.name.data(),preview.name.size());
    preview.editing = ImGui::IsItemActive();
    ImGui::SetNextItemWidth(145 * scale);
    ImGui::Combo("线路",&preview.route,previewRoutes,IM_ARRAYSIZE(previewRoutes));
    ImGui::SetNextItemWidth(145 * scale);
    ImGui::InputInt("WHR",&preview.whr);
    preview.editing |= ImGui::IsItemActive();
    ImGui::SetNextItemWidth(145 * scale);
    ImGui::InputInt("延迟 ms",&preview.rtt);
    preview.editing |= ImGui::IsItemActive();
    ImGui::SetNextItemWidth(145 * scale);
    ImGui::InputInt("抖动 ms",&preview.variation);
    preview.editing |= ImGui::IsItemActive();
    const auto margin = [&](const char* name, int& value, int minimum) {
        ImGui::SetNextItemWidth(145 * scale);
        ImGui::SliderInt(name,&value,minimum,120,"%d px",ImGuiSliderFlags_AlwaysClamp);
        preview.editing |= ImGui::IsItemActive();
    };
    margin("左边距",preview.margins.left,0);
    margin("聊天右边距",preview.margins.chatRight,0);
    int placement = static_cast<int>(preview.chatPlacement);
    ImGui::SetNextItemWidth(145 * scale);
    if (ImGui::Combo("聊天位置",&placement,"框外\0贴能量条\0")) {
        preview.chatPlacement = static_cast<ChatPlacement>(placement);
        preview.margins.chatBottom = chatBottomMargin(preview.chatPlacement);
    }
    margin("聊天下边距",preview.margins.chatBottom,0);
    margin("下边距",preview.margins.bottom,13);
    bool open = visible;
    if (ImGui::Checkbox("展开聊天",&open)) {
        if (open) { visible = true; updateCursor(); }
        else hide();
    }
    if (ImGui::Button("加入样例")) choosePhrase(8);
    ImGui::SameLine();
    if (ImGui::Button("清空聊天")) preview.messages.clear();
    const auto at = ImGui::GetWindowPos(), size = ImGui::GetWindowSize();
    preview.panel = {at,{at.x + size.x,at.y + size.y}};
    ImGui::End();
}
#endif

void drawHud() {
    const float scale = std::min((canvas.max.x - canvas.min.x)/640.f,(canvas.max.y - canvas.min.y)/480.f);
    HudMargins margins;
#if TH09_NATIVE_ROOM_TEST
    if (preview.enabled) {
        drawPreviewControls(scale);
        margins = preview.margins;
    }
#endif
    const float left = canvas.min.x + margins.left * scale;
    const float bottom = canvas.max.y - margins.bottom * scale;
    auto* draw = ImGui::GetBackgroundDrawList();
    draw->PushClipRect(canvas.min,canvas.max,true);
    drawConnection(*draw,left,bottom,scale);
    drawMatchStats(*draw,left,scale);
    if (recovering || escapeAvailable)
        eagler::overlay::DrawHudText(*draw,{left,canvas.min.y + 17 * scale},hudLabelSize * scale,hudWhite,
            escapeAvailable ? "按 Esc 返回标题" : "正在重新连接对手…");
    draw->PopClipRect();
    if (!routeSwitchText.empty()) {
        ImGui::SetNextWindowPos({left,bottom - 10 * scale},ImGuiCond_Always,{0,1});
        ImGui::SetNextWindowBgAlpha(.85f);
        ImGui::Begin("##hud-route",nullptr,hudWindow | ImGuiWindowFlags_AlwaysAutoResize |
            (routeSwitchAvailable ? 0 : ImGuiWindowFlags_NoInputs));
        ImGui::SetWindowFontScale(hudLabelSize * scale / ImGui::GetFont()->FontSize);
        if (routeSwitchAvailable) {
            if (ImGui::SmallButton("切换")) routeSwitchRequest = true;
            switchButton = {ImGui::GetItemRectMin(),ImGui::GetItemRectMax()};
            ImGui::SameLine();
        }
        ImGui::TextUnformatted(routeSwitchText.c_str());
        ImGui::End();
    }

    const float right = canvas.max.x - margins.chatRight * scale;
    drawChatHud(right,canvas.max.y - margins.chatBottom * scale,scale);
}


void lobbyAction(const std::string& action, const std::string& value = {}) {
    if (action == "open-direct" || action == "close-direct") {
        directPage = action == "open-direct";
        issue.clear();
        if (!directPage) ShowLobby();
    } else if (action == "direct-listen" || action == "direct-join") {
        const bool host = action == "direct-listen";
        room_lobby().QueueDirectStart(host,value);
        issue.clear();
    } else if (action == "return") returnRequest = true;
    else if (action == "join" || action == "watch") {
        issue.clear();
        send({{"type","join"},{"code",value},{"spectator",action == "watch"}});
    } else if (action == "seat" && (value == "0" || value == "1")) {
        const int side = value[0] - '0';
        send({{"type","take-seat"},{"seat",side},{"loadout",side},{"nativeRuntime",true}});
    } else if (action == "rework") {
        const auto& current = room();
        if (seatOf(current) == 0 && field(current,"phase",std::string{}) == "lobby")
            send({{"type","settings"},{"playerCount",2},{"difficulty",field(current,"difficulty",1)},{"reworkPoFV",value == "1"}});
    } else if (action == "ready" && value == "0") send({{"type","set-ready"},{"ready",false}});
    else if (action == "ready") {
        if (build.empty() || generation.empty()) issue = "请更新原生运行包后联机。";
        else {
            const auto* base = SDL_GetBasePath();
            const bool swarm = base && std::filesystem::exists(std::filesystem::path(base) / "eagler-swarm-turn.exe");
            send({{"type","resource-progress"},{"status","ready"},{"stage","runtime"},{"percent",100},{"nativeRuntime",true}});
            send({{"type","set-ready"},{"ready",true},{"runtimeGeneration",generation},{"nativeRuntime",true},{"swarmDirect",swarm}});
        }
    } else if (action == "open-account") {
        if (room_lobby().CanSignIn()) accountForm.emplace();
    } else if (action == "send-chat" && !value.empty()) {
        send({{"type","free-chat"},{"text",value},{"serial",field(room(),"startSerial",0u)}});
    } else if (action == "swarm") send({{"type","relay-preference"},{"swarm",value == "1"}});
    else if (action == "start") {
        issue.clear();
        if (build.empty() || generation.empty()) issue = "请更新原生运行包后联机。";
        else {
            const auto& current = room();
            send({{"type","start"},{"adonisMode",field(current,"adonisMode",0u)},
                {"inputDelay",field(current,"inputDelay",0u)},{"inputDelayAuto",field(current,"inputDelayAuto",false)},
                {"predictionReserve",field(current,"predictionReserve",2u)}});
        }
    } else if (action == "create" || action == "leave" || action == "directory" || action == "spectate") {
        issue.clear();
        if (action == "spectate" && (build.empty() || generation.empty())) issue = "请更新原生运行包后联机。";
        else send({{"type",action}});
    }
}

void drawDirectory() {
    if (ImGui::Button("创建房间")) lobbyAction("create");
    ImGui::SameLine();
    if (ImGui::Button("刷新")) lobbyAction("directory");
    ImGui::SameLine();
    if (ImGui::Button("IP 直连")) lobbyAction("open-direct");
    ImGui::SetNextItemWidth(130);
    const bool enter = ImGui::InputTextWithHint("##room-code","房间号",roomCode.data(),roomCode.size(),ImGuiInputTextFlags_CharsDecimal | ImGuiInputTextFlags_EnterReturnsTrue);
    ImGui::SameLine();
    if (ImGui::Button("加入") || enter) lobbyAction("join",roomCode.data());
    ImGui::Separator();
    const auto rooms = field(snapshot,"rooms",Json::array());
    bool any = false;
    if (rooms.is_array()) for (const auto& entry : rooms) {
        const auto code = field(entry,"code",std::string{});
        if (!validId(code,"0123456789",4,8)) continue;
        any = true;
        const bool playing = field(entry,"phase",std::string{}) != "lobby";
        ImGui::PushID(code.c_str());
        if (ImGui::SmallButton(playing ? "旁观" : "加入")) lobbyAction(playing ? "watch" : "join",code);
        ImGui::SameLine();
        ImGui::Text("%s | %s",code.c_str(),playing ? "对局中" : "等待玩家");
        ImGui::PopID();
    }
    if (!any) ImGui::TextDisabled("暂无公开房间");
}

void drawDirect() {
    if (ImGui::Button("返回大厅")) lobbyAction("close-direct");
    ImGui::SetNextItemWidth(105);
    const bool listen = ImGui::InputTextWithHint("##udp-port","端口",directPortInput.data(),directPortInput.size(),ImGuiInputTextFlags_CharsDecimal | ImGuiInputTextFlags_EnterReturnsTrue);
    ImGui::SameLine();
    if (ImGui::Button("监听 UDP") || listen) lobbyAction("direct-listen",directPortInput.data());
    ImGui::SetNextItemWidth(180);
    const bool join = ImGui::InputTextWithHint("##udp-address","对方 IPv4:端口",directAddress.data(),directAddress.size(),ImGuiInputTextFlags_EnterReturnsTrue);
    ImGui::SameLine();
    if (ImGui::Button("连接") || join) lobbyAction("direct-join",directAddress.data());
    ImGui::TextWrapped("跨网联机时，请房主在路由器转发所填的 UDP 端口。");
}

void drawSeats(const Json& current, bool waiting) {
    const auto& roster = seats(current);
    for (size_t i = 0; i < 2; ++i) {
        const auto entry = i < roster.size() ? roster[i] : Json{};
        const auto profile = field(entry,"profile",Json{});
        ImGui::PushID(static_cast<int>(i));
        const auto name = field(entry,"name",std::string{});
        const int rating = field(profile,"rating",0);
        const auto score = rating > 0 ? " | " + std::to_string(rating) : std::string{};
        ImGui::Text("%uP | %s%s%s%s",static_cast<unsigned>(i + 1),name.empty() ? (entry.is_null() ? "空位" : "玩家") : name.c_str(),
            field(entry,"nativeRuntime",false) ? " | 原生" : "",score.c_str(),field(entry,"ready",false) ? " | 已准备" : "");
        if (entry.is_null() && waiting) {
            ImGui::SameLine();
            if (ImGui::SmallButton("入座")) lobbyAction("seat",std::to_string(i));
        }
        ImGui::PopID();
    }
}

void drawRoom(const Json& current, bool canChat) {
    if (ImGui::Button("返回大厅")) lobbyAction("leave");
    ImGui::SameLine();
    ImGui::Text("房间 #%s",field(snapshot,"code",std::string{}).c_str());
    ImGui::Separator();
    const bool waiting = field(current,"phase",std::string{}) == "lobby";
    drawSeats(current,waiting);
    const int side = seatOf(current);
    const bool rework = field(current,"reworkPoFV",false);
    if (side < 0) {
        if (ImGui::Button("旁观")) lobbyAction("spectate");
    } else if (waiting) {
        const auto& entry = seats(current)[side];
        const bool ready = field(entry,"ready",false);
        if (ImGui::Button(ready ? "取消准备" : "准备")) lobbyAction("ready",ready ? "0" : "1");
        if (side == 0) {
            ImGui::SameLine();
            if (ImGui::Button("开始")) lobbyAction("start");
            ImGui::SameLine();
            if (ImGui::Button(rework ? "平衡补丁：开" : "平衡补丁：关")) lobbyAction("rework",rework ? "0" : "1");
        } else if (rework) ImGui::TextDisabled("平衡补丁（ReworkPoFV）");
        if (field(current,"swarmAvailable",false)) {
            const bool swarm = field(entry,"preferSwarm",false);
            if (ImGui::SmallButton(swarm ? "Swarm 已选" : "选择 Swarm")) lobbyAction("swarm",swarm ? "0" : "1");
        }
        ImGui::SetNextItemWidth(135);
        int route = static_cast<int>(room_lobby().InitialRoute());
        if (ImGui::Combo("开局线路",&route,startupRouteLabels.data(),static_cast<int>(startupRouteLabels.size())))
            room_lobby().SetInitialRoute(static_cast<unsigned>(route));
    }
    const auto messages = field(snapshot,"chat",Json::array());
    if (messages.is_array() && !messages.empty()) {
        ImGui::BeginChild("##lobby-chat",{0,65},true);
        const auto begin = messages.size() > 24 ? messages.size() - 24 : 0;
        for (size_t i = begin; i < messages.size(); ++i) {
            const auto& entry = messages[i];
            const auto text = field(entry,"text",phraseText(field(entry,"phrase",std::string{})));
            if (!text.empty()) ImGui::TextWrapped("%s %s",field(entry,"name",std::string{}).c_str(),text.c_str());
        }
        ImGui::EndChild();
    }
    if (canChat) {
        ImGui::SetNextItemWidth(-64);
        const bool enter = ImGui::InputTextWithHint("##message","发言",chatInput.data(),chatInput.size(),ImGuiInputTextFlags_EnterReturnsTrue);
        ImGui::SameLine();
        if (ImGui::Button("发送") || enter) {
            lobbyAction("send-chat",chatInput.data());
            chatInput.fill('\0');
        }
    }
}

void drawConnecting() {
    if (recovering) ImGui::TextWrapped("正在重新连接对手…");
    else if (phase == RoomPhase::loadingSpectator) ImGui::TextWrapped("正在等待旁观数据…");
    else if (phase == RoomPhase::synchronizing) ImGui::TextWrapped("正在同步对局…");
    else if (!directPage) ImGui::TextWrapped("正在连接其他玩家…");
    else if (directPort.empty()) ImGui::TextWrapped("正在连接对手的 UDP 端口…");
    else ImGui::TextWrapped("正在 UDP %s 端口等待对手…",directPort.c_str());
    if (!directPage || phase == RoomPhase::synchronizing)
        ImGui::ProgressBar(total ? static_cast<float>(completed) / total : 0.f,{-1,0});
    if (ImGui::Button(directPage ? "取消直连" : "取消并回房")) lobbyAction("return");
}

void drawLobby() {
    const auto size = ImGui::GetIO().DisplaySize;
    const auto& current = room();
    const bool inRoom = !directPage && current.is_object();
    const bool canChat = field(snapshot,"registered",false);
    const bool signedIn = field(snapshot,"accountSignedIn",false) || canChat;
    const bool connecting = phase == RoomPhase::connecting || phase == RoomPhase::loadingSpectator ||
        phase == RoomPhase::synchronizing;
    if (signedIn || connecting) accountForm.reset();
    if (accountForm) {
        auto result = accountForm->Draw(field(snapshot,"accountSigningIn",false),field(snapshot,"accountIssue",std::string{}));
        if (result.close) accountForm.reset();
        if (!result.credentials.password.empty()) {
            snapshot["accountIssue"] = "";
            if (!room_lobby().SignIn(std::move(result.credentials.identity),std::move(result.credentials.password)))
                snapshot["accountIssue"] = "无法提交登录，请重试。";
        }
        return;
    }
    ImGui::SetNextWindowPos({size.x - 8.f,8.f},ImGuiCond_Always,{1,0});
    ImGui::SetNextWindowSize({std::clamp(size.x - 16.f,1.f,416.f),std::max(1.f,size.y - 16.f)},ImGuiCond_Always);
    bool open = true;
    const auto flags = ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse;
    if (ImGui::Begin("東方花映塚 | 联机",&open,flags)) {
        if (!connecting && !directPage && (signedIn || room_lobby().CanSignIn())) {
            if (signedIn) ImGui::TextDisabled("已登录");
            else if (ImGui::Button("登录")) lobbyAction("open-account");
            ImGui::Separator();
        }
        if (connecting) drawConnecting();
        else if (directPage) drawDirect();
        else if (inRoom) drawRoom(current,canChat);
        else drawDirectory();
        const auto status = directPage ? std::string{} : field(snapshot,inRoom ? "status" : "directoryStatus",std::string{});
        if (!issue.empty() || !status.empty()) ImGui::TextWrapped("%s",issue.empty() ? status.c_str() : issue.c_str());
    }
    ImGui::End();
    if (!open) closeLobbyRequested = true;
}

bool ensureLobbyGui() {
    std::string font = th09::runtime_path("/unifont.otf");
    if (const auto* base = SDL_GetBasePath()) font = std::string(base) + "unifont.otf";
    static const std::string glyphs = [] {
        std::string text = "昵称聊天线路延迟抖动浮层调试花映塚回房加入样例清空左右上下边距登录后可自由发言输入消息";
        for (const auto& phrase : th09::desktop::quickPhrases) text += phrase.text;
        return text;
    }();
    return lobbyGui.Open(owner,font,glyphs,true);
}

} // namespace

bool Open(SDL_Window* window) {
    owner = window;
#if TH09_NATIVE_ROOM_TEST
    preview = {};
    preview.enabled = environment("TH09_NATIVE_HUD_PREVIEW") == "1";
#endif
    try {
        const auto& runtime = th09::desktop::room_runtime();
        build = runtime.build;
        generation = runtime.runtimeGeneration;
    } catch (const std::exception& error) {
        build.clear();
        generation.clear();
        issue = "请更新原生运行包后联机。";
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what());
    }
    return true;
}

void Close() {
    SetRouteSwitch(nullptr, -1, nullptr, -1, false);
    hide();
    lobbyGui.Close();
    accountForm.reset();
    roomCode.fill('\0');
    directPortInput = {"10800"};
    directAddress.fill('\0');
    chatInput.fill('\0');
    closeLobbyRequested = false;
    owner = nullptr;
    snapshot = nullptr;
    issue.clear();
    directPage = false;
    directPort.clear();
    connectionStatus = {};
    matchStats.reset();
#if TH09_NATIVE_ROOM_TEST
    preview = {};
#endif
    chatPanel = chatHistory = switchButton = chatToggle = {};
    chatFinger.reset();
    editingChat = pointerPressed = false;
    phrasePage = 0;
    hudDraft.fill('\0');
    gameChat.clear();
    completed = total = 0;
    phase = RoomPhase::idle;
    rendered = recovering = escapeAvailable = escapeRequest = returnRequest = false;
}

bool ShowLobby() {
    if (!owner || !ensureLobbyGui()) return false;
    if (!previewEnabled() && !directPage && !room_lobby().Open()) issue = "尚未配置联机服务器";
    if (!visible) {
        visible = true;
        updateCursor();
    }
    return true;
}

bool HandleEvent(const SDL_Event& event) {
    if (!owner) return false;
    if (event.type == SDL_EVENT_FINGER_DOWN || event.type == SDL_EVENT_FINGER_MOTION ||
        event.type == SDL_EVENT_FINGER_UP || event.type == SDL_EVENT_FINGER_CANCELED) {
        const auto& touch = event.tfinger;
        if (touch.windowID && touch.windowID != SDL_GetWindowID(owner)) return false;
        int width = 0, height = 0;
        SDL_GetWindowSize(owner,&width,&height);
        const bool hit = width > 0 && height > 0 && hitChatToggle(touch.x * width,touch.y * height,true);
        if (event.type == SDL_EVENT_FINGER_DOWN) {
            if (!hit || chatFinger) return false;
            chatFinger = touch.fingerID;
            return true;
        }
        if (chatFinger != touch.fingerID) return false;
        if (event.type != SDL_EVENT_FINGER_MOTION) {
            chatFinger.reset();
            if (event.type == SDL_EVENT_FINGER_UP && hit) toggleChat();
        }
        return true;
    }
#if TH09_NATIVE_ROOM_TEST
    if (preview.enabled && event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat && event.key.scancode == SDL_SCANCODE_F8) {
        preview.controls = !preview.controls;
        preview.editing = false;
        lobbyGui.SuspendInput();
        updateCursor();
        return true;
    }
    if (preview.enabled && preview.editing &&
        (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP ||
         event.type == SDL_EVENT_TEXT_EDITING || event.type == SDL_EVENT_TEXT_INPUT)) return lobbyGui.HandleEvent(event);
#endif
    if (visible && !gameOwnsInput() && !previewEnabled() && accountForm && lobbyGui.HandleEvent(event)) return true;
    if (event.type == SDL_EVENT_KEY_DOWN && event.key.scancode == SDL_SCANCODE_ESCAPE && escapeAvailable) {
        if (!event.key.repeat) escapeRequest = true;
        return true;
    }
    if ((event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP) && event.key.scancode == SDL_SCANCODE_F2) {
        if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) {
            if (visible) hide();
            else ShowLobby();
        }
        return true;
    }
    if (roomChatAvailable() && event.type == SDL_EVENT_KEY_UP && event.key.scancode == SDL_SCANCODE_LALT &&
        !(event.key.mod & (SDL_KMOD_CTRL | SDL_KMOD_SHIFT | SDL_KMOD_GUI))) {
        toggleChat();
        return true;
    }
    if (visible && !gameOwnsInput() && !previewEnabled()) return lobbyGui.HandleEvent(event);
    if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
        pointerPressed = editingChat = false;
        chatFinger.reset();
#if TH09_NATIVE_ROOM_TEST
        preview.editing = false;
#endif
        return lobbyGui.HandleEvent(event);
    }
    if (visible && event.type == SDL_EVENT_KEY_DOWN && event.key.scancode == SDL_SCANCODE_ESCAPE && !editingChat) {
        hide();
        return true;
    }
    if (visible && !directPage && !editingChat &&
        (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP) &&
        event.key.scancode >= SDL_SCANCODE_1 && event.key.scancode <= SDL_SCANCODE_9) {
        if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat)
            choosePhrase(static_cast<unsigned>(event.key.scancode - SDL_SCANCODE_1));
        return true;
    }
    if (event.type == SDL_EVENT_MOUSE_MOTION) {
        if (event.motion.which == SDL_TOUCH_MOUSEID && chatFinger) return true;
        lobbyGui.HandleEvent(event);
        return pointerPressed || chatPanel.Contains(event.motion.x,event.motion.y) ||
            chatHistory.Contains(event.motion.x,event.motion.y) ||
            hitChatToggle(event.motion.x,event.motion.y);
    }
    if (event.type == SDL_EVENT_MOUSE_WHEEL && chatHistory.Contains(event.wheel.mouse_x,event.wheel.mouse_y))
        return lobbyGui.HandleEvent(event);
    if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_UP) {
        if (event.button.which == SDL_TOUCH_MOUSEID &&
            (chatFinger || hitChatToggle(event.button.x,event.button.y,true))) return true;
        const bool hit = chatPanel.Contains(event.button.x,event.button.y) ||
            chatHistory.Contains(event.button.x,event.button.y) ||
            switchButton.Contains(event.button.x,event.button.y) || hitChatToggle(event.button.x,event.button.y)
#if TH09_NATIVE_ROOM_TEST
            || (preview.enabled && preview.panel.Contains(event.button.x,event.button.y))
#endif
            ;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && event.button.button == SDL_BUTTON_LEFT)
            pointerPressed = hit;
        const bool handled = pointerPressed || hit;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_UP && event.button.button == SDL_BUTTON_LEFT) pointerPressed = false;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && !hit && visible) hide();
        lobbyGui.HandleEvent(event);
        return handled;
    }
    return editingChat && lobbyGui.HandleEvent(event);
}

bool CapturesKeyboard() {
#if TH09_NATIVE_ROOM_TEST
    if (preview.enabled) return preview.editing || editingChat;
#endif
    return visible && (!gameOwnsInput() || editingChat);
}

bool NeedsPresentation() {
    return roomChatAvailable() || visible || recovering || escapeAvailable || connectionStatus.route || !gameChat.empty() || !routeSwitchText.empty() || rendered;
}

void Composite(int x, int y, int width, int height) {
#if TH09_NATIVE_ROOM_TEST
    static const auto automation = environment("TH09_NATIVE_ROOM_AUTOMATION");
    static unsigned tick = 0;
    if (!automation.empty() && ++tick % 20 == 0) {
        const auto input = std::filesystem::path(automation) / "action.json";
        std::ifstream file(input);
        if (file) {
            auto command = Json::parse(file,nullptr,false);
            file.close();
            std::filesystem::remove(input);
            const auto kind = field(command,"type",std::string{});
            if (kind == "hud-preview" && preview.enabled) {
                preview.whr = field(command,"whr",preview.whr);
                preview.rtt = field(command,"rtt",preview.rtt);
                preview.variation = field(command,"variation",preview.variation);
                preview.margins.left = std::clamp(field(command,"left",preview.margins.left),0,120);
                preview.margins.chatRight = std::clamp(field(command,"right",preview.margins.chatRight),0,120);
                if (command.contains("chatPlacement")) {
                    preview.chatPlacement = field(command,"chatPlacement",std::string{}) == "gauge" ?
                        ChatPlacement::overGauge : ChatPlacement::outsidePlayfield;
                    preview.margins.chatBottom = chatBottomMargin(preview.chatPlacement);
                }
                preview.margins.chatBottom = std::clamp(field(command,"chatBottom",preview.margins.chatBottom),0,120);
                preview.margins.bottom = std::clamp(field(command,"bottom",preview.margins.bottom),13,120);
                preview.controls = field(command,"controls",preview.controls);
                const auto name = field(command,"name",std::string(preview.name.data()));
                const auto copied = eagler::overlay::CompactHudText(name,124);
                SDL_strlcpy(preview.name.data(),copied.c_str(),preview.name.size());
                if (field(command,"chat",false)) choosePhrase(8);
                if (field(command,"open",false)) ShowLobby();
                else hide();
            } else if (kind == "show") ShowLobby();
            else if (kind == "hide") hide();
            else if (kind == "chat-touch") {
                SDL_Event touch{};
                touch.type = field(command,"down",true) ? SDL_EVENT_FINGER_DOWN : SDL_EVENT_FINGER_UP;
                touch.tfinger.windowID = SDL_GetWindowID(owner);
                touch.tfinger.fingerID = 1;
                touch.tfinger.x = field(command,"x",0.f);
                touch.tfinger.y = field(command,"y",0.f);
                const bool consumed = HandleEvent(touch);
                SDL_Log("TH09_TEST_CHAT_TOUCH consumed=%d open=%d",consumed,visible);
            }
            else if (kind == "return-room") returnRequest = true;
            else if (kind == "lobby-action" && ShowLobby() && !gameOwnsInput())
                lobbyAction(field(command,"action",std::string{}),field(command,"value",std::string{}));
            else if (kind == "resize") SDL_SetWindowSize(owner,
                std::clamp(field(command,"width",320),320,1920),
                std::clamp(field(command,"height",240),240,1080));
            else if (kind == "lobby-input" && visible) {
                SDL_Event event{};
                const auto value = field(command,"value",std::string{});
                if (command.contains("wheel")) {
                    event.type = SDL_EVENT_MOUSE_MOTION;
                    event.motion.windowID = SDL_GetWindowID(owner);
                    event.motion.x = field(command,"x",0.f);
                    event.motion.y = field(command,"y",0.f);
                    HandleEvent(event);
                    SDL_Event wheel{};
                    wheel.type = SDL_EVENT_MOUSE_WHEEL;
                    wheel.wheel.windowID = SDL_GetWindowID(owner);
                    wheel.wheel.mouse_x = event.motion.x;
                    wheel.wheel.mouse_y = event.motion.y;
                    wheel.wheel.y = field(command,"wheel",0.f);
                    event = wheel;
                } else if (command.contains("x") && command.contains("y")) {
                    event.type = field(command,"down",true) ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
                    event.button.windowID = SDL_GetWindowID(owner);
                    event.button.button = SDL_BUTTON_LEFT;
                    event.button.x = field(command,"x",0.f);
                    event.button.y = field(command,"y",0.f);
                } else if (const auto key = field(command,"key",std::string{}); !key.empty()) {
                    event.type = field(command,"down",true) ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
                    event.key.windowID = SDL_GetWindowID(owner);
                    event.key.scancode = SDL_GetScancodeFromName(key.c_str());
                } else {
                    event.type = SDL_EVENT_TEXT_INPUT;
                    event.text.windowID = SDL_GetWindowID(owner);
                    event.text.text = value.c_str();
                }
                if (event.type == SDL_EVENT_MOUSE_WHEEL) HandleEvent(event);
                else lobbyGui.HandleEvent(event);
            } else if ((kind == "udp-listen" || kind == "udp-join") && ShowLobby()) {
                lobbyAction("open-direct");
                lobbyAction(kind == "udp-listen" ? "direct-listen" : "direct-join",field(command,"endpoint",std::string{}));
            } else if (kind == "esc" || kind == "confirm") {
                SDL_Event event{};
                event.type = SDL_EVENT_KEY_DOWN;
                event.key.scancode = kind == "confirm" ? SDL_SCANCODE_Z : SDL_SCANCODE_ESCAPE;
                SDL_PushEvent(&event);
            } else send(std::move(command));
        }
    }
#endif
    const bool showLobby = visible && !gameOwnsInput() && !previewEnabled();
    const bool showHud = roomChatAvailable() || (visible && gameOwnsInput()) || recovering || escapeAvailable || connectionStatus.route || matchStats ||
        !gameChat.empty() || !routeSwitchText.empty();
    rendered = (showLobby || showHud) && width > 0 && height > 0;
    if (!rendered) return;
    const auto frameStarted = SDL_GetTicksNS();
    int windowH = 0;
    if (!SDL_GetWindowSizeInPixels(owner,nullptr,&windowH)) return;
    chatPanel = chatHistory = switchButton = chatToggle = {};
    if (ensureLobbyGui()) {
        int logicalWidth = 0, logicalHeight = 0, pixelWidth = 0;
        SDL_GetWindowSize(owner,&logicalWidth,&logicalHeight);
        SDL_GetWindowSizeInPixels(owner,&pixelWidth,nullptr);
        if (logicalWidth > 0 && logicalHeight > 0 && pixelWidth > 0 && windowH > 0) {
            const float sx = float(logicalWidth) / pixelWidth, sy = float(logicalHeight) / windowH;
            canvas = {{x * sx,y * sy},{(x + width) * sx,(y + height) * sy}};
            lobbyGui.Draw(showLobby ? +[] { drawHud(); drawLobby(); } : drawHud);
        }
    }
    if (std::exchange(closeLobbyRequested,false)) hide();
    const auto renderDuration = SDL_GetTicksNS() - frameStarted;
#if TH09_NATIVE_ROOM_TEST
    if (!automation.empty()) {
        const auto directory = std::filesystem::path(automation);
        const bool wholeWindow = std::filesystem::remove(directory / "capture-window");
        if (wholeWindow || std::filesystem::remove(directory / "capture")) {
            int shotX = x, shotY = windowH - y - height, shotWidth = width, shotHeight = height;
            if (wholeWindow) {
                shotX = shotY = 0;
                if (!SDL_GetWindowSizeInPixels(owner,&shotWidth,&shotHeight)) return;
            }
            if (shotWidth <= 0 || shotHeight <= 0) return;
            SDL_Log("th09 overlay capture %dx%d",shotWidth,shotHeight);
            std::vector<unsigned char> rgba(static_cast<size_t>(shotWidth) * shotHeight * 4);
            GLint readFramebuffer = 0;
            glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING,&readFramebuffer);
            glBindFramebuffer(GL_READ_FRAMEBUFFER,0);
            glReadPixels(shotX,shotY,shotWidth,shotHeight,GL_RGBA,GL_UNSIGNED_BYTE,rgba.data());
            glBindFramebuffer(GL_READ_FRAMEBUFFER,readFramebuffer);
            if (auto* surface = SDL_CreateSurfaceFrom(shotWidth,shotHeight,SDL_PIXELFORMAT_RGBA32,rgba.data(),shotWidth*4)) {
                SDL_FlipSurface(surface,SDL_FLIP_VERTICAL);
                SDL_SaveBMP(surface,(directory / "overlay.bmp").string().c_str());
                SDL_DestroySurface(surface);
            }
        }
    }
#endif
    static const bool benchmark = !environment("EAGLER_TH09_OVERLAY_BENCH").empty();
    if (benchmark) {
        static unsigned samples = 0;
        static Uint64 sum = 0, maximum = 0;
        if (++samples > 30) {
            sum += renderDuration;
            maximum = std::max(maximum,renderDuration);
        }
        if (samples == 270)
            SDL_Log("th09 overlay CPU: %.3f ms mean, %.3f ms max (240 frames)",sum / 240e6,maximum / 1e6);
    }
}

void SetRoomPhase(RoomPhase next, unsigned done, unsigned count) {
    if (phase == next && completed == done && total == count) return;
    const bool wasInGame = gameOwnsInput();
    phase = next;
    updateGameChat();
    completed = done;
    total = count;
    if (gameOwnsInput() && !wasInGame) hide();
    if (phase == RoomPhase::connecting || phase == RoomPhase::loadingSpectator) ShowLobby();
}

void SetConnectionStatus(ConnectionStatus status) { connectionStatus = status; }

void SetMatchStats(std::optional<MatchStats> stats) { matchStats = stats; }

void SetTransportRecovering(bool next) {
    if (recovering == next) return;
    recovering = next;
}

void SetRouteSwitch(const char* from, int fromMs, const char* to, int toMs, bool switching) {
    const bool available = from && to && !switching;
    std::string text;
    if (switching) text = "正在切换…";
    else if (available) text = std::string(from) + " " + (fromMs < 0 ? "--" : std::to_string(fromMs)) +
        " ms → " + to + " " + std::to_string(toMs) + " ms";
    if (text == routeSwitchText && available == routeSwitchAvailable) return;
    routeSwitchText = std::move(text);
    routeSwitchAvailable = available;
    if (!available) routeSwitchRequest = false;
    updateCursor();
}

bool TakeRouteSwitchRequest() { return std::exchange(routeSwitchRequest, false); }

void SetEscapeAvailable(bool next) {
    if (escapeAvailable == next) return;
    escapeAvailable = next;
    if (next && phase != RoomPhase::idle) SDL_Log("Peer unresponsive: Esc can return to title");
}

bool TakeEscapeRequest() { return std::exchange(escapeRequest,false); }
bool TakeReturnRequest() { return std::exchange(returnRequest,false); }

void FinishRoom(const char* error, bool showRoom) {
    SetRouteSwitch(nullptr, -1, nullptr, -1, false);
    SetTransportRecovering(false);
    SetRoomPhase(RoomPhase::idle);
    issue = error ? error : "";
    if (showRoom) ShowLobby();
    else hide();
    SetEscapeAvailable(showRoom && !issue.empty());
}

void AdoptRoom(const Json& options) {
    const auto udp = field(options,"udp",Json{});
    directPage = udp.is_object();
    directPort = directPage && field(udp,"host",false) ? field(udp,"endpoint",std::string{}) : "";
    if (directPage) {
        gameChat.clear();
    }
}

void RefreshLobby() {
    snapshot = room_lobby().Snapshot();
#if TH09_NATIVE_ROOM_TEST
    if (SDL_getenv("TH09_NATIVE_ROOM_AUTOMATION")) {
        const auto state = Json{{"code",field(snapshot,"code",std::string{})},
            {"room",field(snapshot,"room",Json{})},{"start",field(snapshot,"start",Json{})},
            {"build",build},{"generation",generation},{"issue",issue}}.dump();
        SDL_Log("TH09_TEST_LOBBY %s",state.c_str());
    }
#endif
    updateGameChat();
}

void SetLobbyIssue(std::string text) {
    issue = std::move(text);
}

} // namespace Th09Overlay
