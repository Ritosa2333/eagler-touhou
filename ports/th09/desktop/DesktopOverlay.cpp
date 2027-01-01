#include "DesktopOverlay.hpp"
#include "RoomLobby.hpp"
#include <imgui.h>
#include <SDL3/SDL.h>
#include "Th09QuickChat.hpp"

#include <eagler/overlay/AccountPanel.hpp>
#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/RoomChat.hpp>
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
eagler::overlay::MatchStatsBuffer matchStats;
using ChatLine = eagler::overlay::ChatHudMessage;
std::vector<ChatLine> gameChat;
bool pointerPressed = false;
eagler::overlay::ChatComposer composer;
using Bounds = eagler::overlay::HudRect;
Bounds canvas, chatPanel, chatHistory, switchButton, chatToggle;
std::optional<SDL_FingerID> chatFinger;
eagler::overlay::ChatHud gameChatHud;
enum class ChatPlacement { outsidePlayfield, overGauge };
constexpr ChatPlacement defaultChatPlacement = ChatPlacement::outsidePlayfield;

constexpr int chatBottomMargin(ChatPlacement placement) {
    return placement == ChatPlacement::outsidePlayfield ? 0 : 13;
}

struct HudMargins { int left = 16, chatRight = 0, chatBottom = chatBottomMargin(defaultChatPlacement), bottom = 14; };

std::string routeSwitchText;
std::string directPort;
bool directPage = false;
constexpr std::array<const char*, 4> startupRouteLabels{"自动", "直连 / NAT4", "Swarm", "TURN"};
unsigned completed = 0, total = 0;
bool visible = false, recovering = false, escapeAvailable = false, escapeConfirmsExit = false;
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

bool roomChatAvailable() { return !directPage && gameOwnsInput(); }

void updateCursor() {
    const bool needed = visible || routeSwitchAvailable;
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
    composer.editing = false;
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

void choosePhrase(unsigned slot) {
    const auto index = composer.Index(slot);
    if (index >= th09::desktop::quickPhrases.size()) return;
    const auto& phrase = th09::desktop::quickPhrases[index];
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
    {
        if (status.link.route.empty() || !status.player) return;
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
    eagler::overlay::DrawPeerStatus(draw,{left,bottom + 2 * scale},scale,name,whr,
        status.link,lobbyGui.BoldFont());
}

void drawMatchStats(ImDrawList& draw, float left, float scale) {
    const auto stats = matchStats.Take();
    if (stats) eagler::overlay::DrawMatchStats(draw,{left,canvas.min.y + scale},scale,*stats,lobbyGui.BoldFont());
}

void drawChatPicker(float width, float scale) {
    const auto result = composer.Draw(width,scale,field(snapshot,"registered",false),
        th09::desktop::quickPhrases.size(),[](unsigned index){ return th09::desktop::quickPhrases[index].text; });
    if (result.returnToRoom) returnRequest = true;
    if (result.slot >= 0) choosePhrase(static_cast<unsigned>(result.slot));
    if (result.text.empty()) return;
    send({{"type","free-chat"},{"text",result.text},{"serial",field(room(),"startSerial",0u)}});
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

    const auto* font = lobbyGui.BoldFont();
    if (!font) font = ImGui::GetFont();
    const auto hit = gameChatHud.Draw(canvas,right,bottom,scale,gameChat,font,visible,drawChatPicker);
    chatToggle = hit.toggle;
    chatHistory = hit.history;
    chatPanel = hit.picker;
    if (hit.togglePressed) toggleChat();
}

void drawHud() {
    const float scale = std::min((canvas.max.x - canvas.min.x)/640.f,(canvas.max.y - canvas.min.y)/480.f);
    HudMargins margins;
    const float left = canvas.min.x + margins.left * scale;
    const float bottom = canvas.max.y - margins.bottom * scale;
    auto* draw = ImGui::GetBackgroundDrawList();
    draw->PushClipRect(canvas.min,canvas.max,true);
    drawConnection(*draw,left,bottom,scale);
    drawMatchStats(*draw,left,scale);
    if ((recovering || escapeAvailable) && !(escapeConfirmsExit && eagler::overlay::RoomAbandonPromptOpen())) {
        const char* shortcut = escapeConfirmsExit ? "按 Esc 查看退出选项" : "按 Esc 返回标题";
        eagler::overlay::DrawHudText(*draw,{left,canvas.min.y + 17 * scale},hudLabelSize * scale,hudWhite,
            escapeAvailable ? shortcut : "正在重新连接对手…");
    }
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

// A local launcher or replay session has no room identity to load.
void loadRoomIdentity() {
    if (!build.empty() && !generation.empty()) return;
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
}

} // namespace

bool Open(SDL_Window* window) {
    owner = window;
    build.clear();
    generation.clear();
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
    matchStats.Update({});
    chatPanel = chatHistory = switchButton = chatToggle = {};
    chatFinger.reset();
    composer.editing = pointerPressed = false;
    composer = {};
    gameChat.clear();
    completed = total = 0;
    phase = RoomPhase::idle;
    rendered = recovering = escapeAvailable = escapeConfirmsExit = escapeRequest = returnRequest = false;
}

bool ShowLobby() {
    if (!owner || !ensureLobbyGui()) return false;
    loadRoomIdentity();
    if (!directPage && !room_lobby().Open()) issue = "尚未配置联机服务器";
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
    if (visible && !gameOwnsInput() && accountForm && lobbyGui.HandleEvent(event)) return true;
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
    if (visible && !gameOwnsInput()) return lobbyGui.HandleEvent(event);
    if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
        pointerPressed = composer.editing = false;
        chatFinger.reset();
        return lobbyGui.HandleEvent(event);
    }
    if (visible && event.type == SDL_EVENT_KEY_DOWN && event.key.scancode == SDL_SCANCODE_ESCAPE && !composer.editing) {
        hide();
        return true;
    }
    if (visible && !directPage && !composer.editing &&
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
            switchButton.Contains(event.button.x,event.button.y) || hitChatToggle(event.button.x,event.button.y);
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && event.button.button == SDL_BUTTON_LEFT)
            pointerPressed = hit;
        const bool handled = pointerPressed || hit;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_UP && event.button.button == SDL_BUTTON_LEFT) pointerPressed = false;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && !hit && visible) hide();
        lobbyGui.HandleEvent(event);
        return handled;
    }
    return composer.editing && lobbyGui.HandleEvent(event);
}

bool CapturesKeyboard() {
    return visible && (!gameOwnsInput() || composer.editing);
}

bool NeedsPresentation() {
    return roomChatAvailable() || visible || recovering || escapeAvailable || !connectionStatus.link.route.empty() || !gameChat.empty() || !routeSwitchText.empty() || rendered;
}

void Composite(int x, int y, int width, int height) {
    const bool showLobby = visible && !gameOwnsInput();
    const bool showHud = roomChatAvailable() || (visible && gameOwnsInput()) || recovering || escapeAvailable || !connectionStatus.link.route.empty() || matchStats ||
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

void SetMatchStats(std::optional<MatchStats> stats) { matchStats.Update(stats); }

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

void SetEscapeAvailable(bool next, bool confirmExit) {
    if (escapeAvailable == next && escapeConfirmsExit == confirmExit) return;
    escapeAvailable = next;
    escapeConfirmsExit = confirmExit;
    if (next && phase != RoomPhase::idle)
        SDL_Log("Peer unresponsive: Esc %s",confirmExit ? "opens the exit prompt" : "can return to title");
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
    loadRoomIdentity();
    const auto udp = field(options,"udp",Json{});
    directPage = udp.is_object();
    directPort = directPage && field(udp,"host",false) ? field(udp,"endpoint",std::string{}) : "";
    if (directPage) {
        gameChat.clear();
    }
}

void RefreshLobby() {
    snapshot = room_lobby().Snapshot();
    updateGameChat();
}

void SetLobbyIssue(std::string text) {
    issue = std::move(text);
}

} // namespace Th09Overlay
