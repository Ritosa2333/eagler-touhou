#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#include "NativeQuickChat.hpp"
#include "RoomWaitPanel.hpp"
#include "SdlWindowContext.hpp"
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#include <SDL3/SDL.h>
#include <imgui_internal.h>
#ifndef __EMSCRIPTEN__
#include "RoomRestartPanel.hpp"
#include <eagler/input/LauncherKeyboard.hpp>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#else
#include <emscripten.h>
#endif
#include <algorithm>
#include <array>
#include <cfloat>
#include <optional>
#include <utility>

namespace eagler::overlay {
namespace {
SdlImGuiOverlay overlay;
ChatHud chat;
RoomChatTransport transport;
RoomChatView view;
MatchStatsBuffer matchStats;
struct PeerLink {
    PeerHudStatus status;
    std::optional<unsigned> lossPermille;
    HudRect hit{};
    PeerRoutes choices{};
};
std::array<std::optional<PeerLink>, std::tuple_size_v<decltype(view.playerNames)>> peers;
detail::SdlWindowContext host;
std::optional<std::pair<SDL_TouchID, SDL_FingerID>> finger;
std::optional<SDL_MouseID> mouse;
std::string font;
ChatComposer composer;
#ifndef __EMSCRIPTEN__
detail::RoomRestartPanel restart;
std::uint16_t voteHeld = 0;
#endif
HudRect canvas;
ChatHudHitboxes hits;
RoomChatLayout layout{};
float scale = 1;
bool ready = false, chatAvailable = false, expanded = false, returnRequested = false;

std::optional<unsigned> selecting;
HudRect routeMenu{}, leaveButton{};
bool waitingForPeer = false, earlyExitShortcut = false;
detail::RoomWaitPanel waitPanel;
bool ShowWaitBanner() {
    return waitingForPeer || (earlyExitShortcut && waitPanel.HasNotice());
}
const char* replayWarning = nullptr;
bool replayPreview = false;
constexpr const char* fullSlotPreview[] = {
    "录像槽 01-99 已满", "Replay slots 01-99 full", "リプレイ枠 01-99 が満杯"
};
std::uint64_t replayWarningUntil = 0;
constexpr const char* fullSlotMessages[] = {
    "录像槽 01-99 已满，已暂停自动保存。\n可手动选槽保存。未保存就退出会丢失本局录像。",
    "Replay slots 01-99 are full. Auto-save paused.\nPick a slot and save before leaving to keep this replay.",
    "リプレイ枠 01-99 が満杯のため自動保存を停止しました。\n手動で保存先を選べます。保存せずに退出すると記録は失われます。"
};
constexpr const char* busySlotMessages[] = {
    "录像槽被占用，已暂停自动保存。\n请稍后重试或另选槽位。未保存就退出会丢失本局录像。",
    "Replay slot busy. Auto-save paused.\nRetry later or pick another slot before leaving.",
    "リプレイ枠が使用中のため自動保存を停止しました。\n退出前に再試行するか、別の枠を選んでください。"
};
enum ReplayAction { ConfirmOverwrite, SlotChanged, SaveFailed };
struct ReplayText { const char* title; const char* hint; };
constexpr ReplayText replayTexts[][3] = {
    {{"要覆盖录像槽 %02d 吗？", "按 Z 或点空白处进入署名    X / Esc 返回选槽"},
     {"录像槽 %02d 的内容已更改", "请重新选择录像槽。"},
     {"无法读取或保存录像槽 %02d", "请检查后重试。"}},
    {{"Overwrite replay slot %02d?", "Z or tap blank space to name it    X/Esc back"},
     {"Replay slot %02d changed", "Please select a slot again."},
     {"Cannot read or save replay slot %02d", "Check the file and try again."}},
    {{"リプレイ枠 %02d を上書きしますか？", "Z または空白のタップで名前入力    X / Esc で戻る"},
     {"リプレイ枠 %02d の内容が変わりました", "もう一度枠を選んでください。"},
     {"リプレイ枠 %02d を読み書きできません", "ファイルを確認して再度お試しください。"}}
};
struct ReplayNotice {
    char title[128]{};
    const char* hint = nullptr;
    bool temporary = false;
    std::uint64_t until = 0;
} replayNotice;

int RoomLocale(int configured) {
    if (configured >= 0 && configured <= 2) return configured;
#ifdef __EMSCRIPTEN__
    const int locale = EM_ASM_INT({
        const options = Module["eaglerOptions"];
        const language = String(options?.roomReplayLocale || options?.thpracLocale || "");
        return language.startsWith("ja") ? 2 : language.startsWith("en") ? 1 :
               language.startsWith("zh") || language === "chs" ? 0 : -1;
    });
    if (locale >= 0) return locale;
#elif defined(EAGLER_NATIVE_TOUCH)
    if (const int locale = touch::Locale(); locale >= 0) return locale;
#endif
    auto** locales = SDL_GetPreferredLocales(nullptr);
    const std::string_view language = locales && *locales ? (*locales)->language : "";
    const int result = language == "zh" ? 0 : language == "ja" ? 2 : 1;
    SDL_free(locales);
    return result;
}
constexpr char waitText[] = "等待其他玩家输入，恢复后自动继续";
constexpr char leaveText[] = "退出本局";
constexpr unsigned pageSize = 6;
unsigned firstRoute = 0;

struct MenuNavigation {
    RoomMenuBindings keys{};
    std::uint16_t previous = 0, blocked = 0, held = 0, pressed = 0;
    bool active = false;
} nav;

bool BoundToGame(SDL_Scancode key) {
#ifndef __EMSCRIPTEN__
    return eagler::input::Keyboard().Remapped(key);
#else
    (void)key;
    return false;
#endif
}

const char* RouteTitle() {
    return BoundToGame(SDL_SCANCODE_TAB) ? "选择线路" : "选择线路  [Tab]";
}

void PrepareNavigation() {
    if (!nav.keys.confirm) return;
    // Both devices already went through the game's mapping. ImGui handles
    // focus and repeat, while text editing still receives raw SDL events.
    auto& io = ImGui::GetIO();
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableGamepad;
    io.ConfigFlags &= ~ImGuiConfigFlags_NavEnableKeyboard;
    io.BackendFlags |= ImGuiBackendFlags_HasGamepad;
    const auto input = nav.held | std::exchange(nav.pressed,0);
    if (!RoomMenuOpen() || composer.editing || !input) return;
    io.NavInputs[ImGuiNavInput_DpadUp] = bool(input & nav.keys.up);
    io.NavInputs[ImGuiNavInput_DpadDown] = bool(input & nav.keys.down);
    io.NavInputs[ImGuiNavInput_DpadLeft] = bool(input & nav.keys.left);
    io.NavInputs[ImGuiNavInput_DpadRight] = bool(input & nav.keys.right);
    io.NavInputs[ImGuiNavInput_Activate] = bool(input & nav.keys.confirm);
    io.NavInputs[ImGuiNavInput_Input] = bool(input & nav.keys.confirm);
    GImGui->NavDisableHighlight = false;
    GImGui->NavDisableMouseHover = true;
}

void ToggleRoutes(unsigned seat) {
    routeMenu = {};
    if (selecting == seat) {
        selecting.reset();
        return;
    }
    if (!transport.routes || !transport.select || !peers[seat] ||
        !transport.routes(seat,peers[seat]->choices,true)) return;
    selecting = seat;
    const int current = peers[seat]->choices.current;
    firstRoute = current > 0 ? current / pageSize * pageSize : 0;
    expanded = composer.editing = false;
    chat.ResetScroll();
}

void ChooseRoute(unsigned index) {
    if (!selecting) return;
    const auto& routes = peers[*selecting]->choices;
    if (routes.busy || index >= routes.ids.size() || static_cast<int>(index) == routes.current) return;
    if (transport.select(*selecting,routes.ids[index])) selecting.reset();
}

void RoutePicker(float width, float density) {
    const auto& peer = *peers[*selecting];
    const auto& routes = peer.choices;
    const unsigned count = static_cast<unsigned>(routes.labels.size());
    if (firstRoute >= count) firstRoute = 0;
    ImGui::TextUnformatted(routes.busy ? "连接中…" : RouteTitle());
    if (count > pageSize) {
        ImGui::SameLine();
        if (ImGui::SmallButton("<") && firstRoute) firstRoute -= pageSize;
        ImGui::SameLine();
        if (ImGui::SmallButton(">") && firstRoute + pageSize < count) firstRoute += pageSize;
    }
    ImGui::SameLine(width - 28 * density);
    if (ImGui::SmallButton("X")) {
        selecting.reset();
        return;
    }
    const auto& link = peer.status;
    const auto loss = peer.lossPermille ? std::to_string(*peer.lossPermille / 10) + "." +
        std::to_string(*peer.lossPermille % 10) + "%" : "--";
    const auto jitter = link.variation < 0 ? "--" : std::to_string(link.variation) + "ms";
    ImGui::TextColored({.77f,.79f,.84f,1.f},"抖动 %s   丢包 %s",jitter.c_str(),loss.c_str());
    for (unsigned i = firstRoute; i < std::min(count,firstRoute + pageSize); ++i) {
        const bool current = static_cast<int>(i) == routes.current;
        const auto label = std::to_string(i - firstRoute + 1) + "   " + routes.labels[i];
        if (ImGui::Selectable(label.c_str(),current,0,{0,21 * density})) ChooseRoute(i);
        if (current) {
            ImGui::SetItemDefaultFocus();
            ImGui::SameLine(width - 64 * density);
            if (link.rtt >= 0) ImGui::TextColored({.62f,.86f,.72f,1.f},"%dms",link.rtt);
            else ImGui::TextUnformatted("当前");
        }
    }
}

bool OpenRouteAt(float x, float y) {
    if (composer.editing || !matchStats) return false;
    for (unsigned seat = 0; seat < peers.size(); ++seat) {
        if (!peers[seat] || !peers[seat]->hit.Contains(x,y)) continue;
        ToggleRoutes(seat);
        return true;
    }
    return false;
}

bool HitsChat(float x, float y) {
    return leaveButton.Contains(x,y) || hits.toggle.Contains(x,y) || hits.history.Contains(x,y) || hits.picker.Contains(x,y) ||
           (selecting && routeMenu.Contains(x,y));
}

void CancelInput() {
    waitPanel.CancelInput();
#ifndef __EMSCRIPTEN__
    restart.CancelInput();
#endif
    nav.held = nav.pressed = 0;
    finger.reset();
    mouse.reset();
    composer.editing = false;
    overlay.SuspendInput();
}

void Send(RoomChatAction action, std::string_view value) {
    if (view.round && transport.send) transport.send(view.round,action,value);
}

const auto& CurrentPhrase(unsigned slot) {
    const auto index = composer.Index(slot);
    if (!composer.page && slot < view.favorites.size() && !view.favorites[slot].empty()) {
        const auto it = std::find_if(quickPhrases.begin(),quickPhrases.end(),
            [slot](const auto& phrase) {return phrase.id == view.favorites[slot];});
        if (it != quickPhrases.end()) return *it;
    }
    return quickPhrases[index];
}

void ChoosePhrase(unsigned slot) {
    if (composer.Index(slot) < quickPhrases.size()) Send(RoomChatAction::Quick,CurrentPhrase(slot).id);
}

void RequestReturn() {
    if (!RequestRoomReturnIfWaiting()) returnRequested = true;
}

void Picker(float width, float density) {
    const auto action = composer.Draw(width,density,view.canSendFreeChat,quickPhrases.size(),
        [](unsigned index){ return composer.page ? quickPhrases[index].text : CurrentPhrase(index).text; });
    if (action.returnToRoom) RequestReturn();
    if (action.slot >= 0) ChoosePhrase(static_cast<unsigned>(action.slot));
    if (!action.text.empty()) Send(RoomChatAction::Free,action.text);
}

// Waiting is the default. A held shot or confirm must never activate a
// newly appeared exit button. Keyboard and pad users keep the room menu.
void DrawPeerWait() {
    constexpr auto flags = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
        ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing;
    const float center = (canvas.min.x + canvas.max.x) * .5f;
    ImGui::SetNextWindowPos({center,canvas.min.y + 24 * scale},ImGuiCond_Always,{.5f,0});
    ImGui::SetNextWindowSize({380 * scale,50 * scale});
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding,{10 * scale,6 * scale});
    ImGui::PushStyleColor(ImGuiCol_WindowBg,ImVec4(.07f,.08f,.10f,.94f));
    ImGui::Begin("##hud-wait",nullptr,flags);
    ImGui::SetWindowFontScale(.8f * scale);
    ImGui::SetCursorPosY(17 * scale);
    ImGui::TextUnformatted(waitPanel.Notice(waitText));
    if (!waitPanel.Pending()) {
        ImGui::SetCursorPos({278 * scale,6 * scale});
        if (ImGui::Button(leaveText,{92 * scale,38 * scale})) RequestReturn();
        else leaveButton = {ImGui::GetItemRectMin(),ImGui::GetItemRectMax()};
    }
    ImGui::End();
    ImGui::PopStyleColor();
    ImGui::PopStyleVar();
}

void DrawReplayNotice() {
    int alpha = 255;
    if (replayNotice.temporary) {
        const auto now = SDL_GetTicks();
        if (!replayNotice.until) replayNotice.until = now + 5000;
        if (now >= replayNotice.until) return;
        alpha = std::min(255, int(replayNotice.until - now) * 255 / 400);
    }
    auto* title = overlay.BoldFont();
    auto* hint = ImGui::GetFont();
    if (!title) title = hint;
    const auto heading = title->CalcTextSizeA(20,FLT_MAX,0,replayNotice.title);
    const auto controls = hint->CalcTextSizeA(16,FLT_MAX,0,replayNotice.hint);
    const float width = canvas.max.x - canvas.min.x;
    const float box = std::max(heading.x,controls.x) + 20;
    // Leave the corner touch controls visible. The game owns all input,
    // including the release between choosing a slot and confirming it.
    const float ratio = std::min(scale,width * .75f / box);
    const float center = canvas.min.x + width * .5f;
    const float y = canvas.min.y + (ShowWaitBanner() ? 82 : 21) * scale;
    auto& layer = *ImGui::GetForegroundDrawList();
    layer.AddRectFilled({center-box*ratio*.5f,y-4*ratio},
                        {center+box*ratio*.5f,y+(heading.y+controls.y+7)*ratio},
                        IM_COL32(18,20,26,alpha*240/255),4*ratio);
    layer.AddText(title,20*ratio,{center-heading.x*ratio*.5f,y},
                  IM_COL32(255,226,152,alpha),replayNotice.title);
    layer.AddText(hint,16*ratio,{center-controls.x*ratio*.5f,y+(heading.y+3)*ratio},
                  IM_COL32(248,248,252,alpha),replayNotice.hint);
}

void DrawReplayWarning() {
    if (replayNotice.hint) return DrawReplayNotice();
    // Initial loading can use up the preview before there is a HUD to draw.
    if (replayPreview && !replayWarningUntil) replayWarningUntil = SDL_GetTicks() + 5000;
    auto* face = ImGui::GetFont();
    const float size = replayPreview ? 14 : 16;
    const auto extent = face->CalcTextSizeA(size,FLT_MAX,0,replayWarning);
    const float width = canvas.max.x - canvas.min.x;
    const float ratio = std::min(scale,width / (extent.x + 16));
    const float x = replayPreview ? canvas.max.x - (extent.x + 8) * ratio :
                                    canvas.min.x + (width - extent.x * ratio) * .5f;
    const float y = canvas.min.y + (replayPreview ? 3 : ShowWaitBanner() ? 82 : 21) * scale;
    auto& layer = *ImGui::GetForegroundDrawList();
    layer.AddRectFilled({x-6*ratio,y-3*ratio},{x+(extent.x+6)*ratio,y+(extent.y+3)*ratio},
                        IM_COL32(18,20,26,235),4*ratio);
    layer.AddText(face,size*ratio,{x,y},IM_COL32(255,226,152,255),replayWarning);
}

void Draw(bool showReplayWarning) {
    for (auto& peer : peers) if (peer) peer->hit = {};
    if (waitPanel.Asking()) {
        hits = {};
        waitPanel.Draw(canvas,scale,overlay.BoldFont());
        return;
    }
    if (auto stats = matchStats.Take()) {
        auto& draw = *ImGui::GetBackgroundDrawList();
        draw.PushClipRect(canvas.min,canvas.max,true);
        const float left = canvas.min.x + 10 * scale;
        float x = left;
        unsigned links = 0;
        for (unsigned seat = 0; seat < peers.size(); ++seat) {
            auto& peer = peers[seat];
            if (!peer) continue;
            const auto& name = view.playerNames[seat];
            const float start = x;
            x = DrawPeerStatus(draw,{x,canvas.max.y - 12 * scale},scale,
                name.empty() ? "P" + std::to_string(seat + 1) : name,
                {},peer->status,overlay.BoldFont()) + 16 * scale;
            if (transport.routes && transport.routes(seat,peer->choices,false)) {
                peer->hit = {{start,canvas.max.y - 17 * scale},{x - 16 * scale,canvas.max.y}};
                if (!selecting && !expanded && !finger && peer->hit.Contains(ImGui::GetIO().MousePos.x,ImGui::GetIO().MousePos.y))
                    ImGui::SetTooltip("%s",RouteTitle());
            }
            // One loss figure only describes a single remote link.
            stats->lossPermille = links++ == 0 ? peer->lossPermille : std::nullopt;
        }
        DrawMatchStats(draw,{left,canvas.min.y + scale},scale,*stats,overlay.BoldFont());
        draw.PopClipRect();
    }
    if (ShowWaitBanner()) DrawPeerWait();
    if (waitPanel.Asking()) return waitPanel.Draw(canvas,scale,overlay.BoldFont());
#ifndef __EMSCRIPTEN__
    restart.Draw(canvas,scale,overlay.BoldFont(),ShowWaitBanner(),expanded || selecting);
#endif
    if (showReplayWarning) DrawReplayWarning();
    if (!chatAvailable) return;
    if (selecting) {
        const auto& peer = peers[*selecting];
        if (!peer || peer->choices.labels.empty() || !peer->hit.max.x)
            selecting.reset();
        else {
            const float width = 180 * scale;
            const float x = std::min(peer->hit.min.x,canvas.max.x - width);
            routeMenu = ChatHud::DrawPicker("##hud-route-picker",{x,peer->hit.min.y - 2 * scale},
                                            false,width,scale,RoutePicker);
        }
    }
    const bool versus = layout == RoomChatLayout::Versus;
    const float right = canvas.max.x - (versus ? 0 : ChatHud::coopRight * scale);
    const float bottom = canvas.max.y - (versus ? 0 : ChatHud::coopBottom * scale);
    hits = chat.Draw(canvas,right,bottom,
        scale,view.messages,overlay.BoldFont(),expanded,Picker);
    if (waitPanel.Asking()) return waitPanel.Draw(canvas,scale,overlay.BoldFont());
    if (hits.togglePressed) {
        selecting.reset();
        expanded = !expanded;
        if (!expanded) { composer.editing = false; chat.ResetScroll(); }
    }
}

void ShowReplayNotice(int slot, ReplayAction action, const std::string& fallbackFont, int locale) {
    replayNotice = {};
    if (slot < 0 || slot >= 25) return;
    if (font.empty()) font = fallbackFont;
    const auto& text = replayTexts[RoomLocale(locale)][action];
    SDL_snprintf(replayNotice.title,sizeof(replayNotice.title),text.title,slot + 1);
    replayNotice.hint = text.hint;
    replayNotice.temporary = action != ConfirmOverwrite;
}

}

#ifndef __EMSCRIPTEN__
void SetRoomRestartVote(RoomRestartVote vote) {
    restart.Set(std::move(vote),RoomLocale);
}

std::optional<RoomRestartBallot> TakeRoomRestartBallot() {
    return restart.Take();
}
#endif

void SetReplayOverwrite(int slot, const std::string& fallbackFont, int locale) {
    ShowReplayNotice(slot,ConfirmOverwrite,fallbackFont,locale);
}

void ShowReplaySaveError(int slot, bool changed, const std::string& fallbackFont, int locale) {
    ShowReplayNotice(slot,changed ? SlotChanged : SaveFailed,fallbackFont,locale);
}

void AttachRoomChat(RoomChatTransport source, std::string path, RoomChatLayout placement) {
    waitPanel.CancelInput();
    waitPanel = {};
    SetWaitingForPeer(false);
    transport = std::move(source);
    font = std::move(path);
    layout = placement;
}

void PreviewFullReplaySlots(const std::string& fallbackFont) {
    PreviewFullReplaySlots(fallbackFont, -1);
}

void PreviewFullReplaySlots(const std::string& fallbackFont, int locale) {
    // A quick exit can close the window immediately after its first save.
    if (font.empty()) font = fallbackFont;
    replayPreview = true;
    replayWarning = fullSlotPreview[RoomLocale(locale)];
    replayWarningUntil = 0;
}

void SetRoomReplaySlotsFull(bool full, const std::string& fallbackFont, bool results) {
    SetRoomReplaySlotsFull(full, fallbackFont, results, -1);
}

static void SetReplayWarning(const char* message, const std::string& fallbackFont, bool results) {
    if (!message) {
        replayWarning = nullptr;
    } else if (replayWarning != message) {
        if (font.empty()) font = fallbackFont;
        replayWarning = message;
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION,"%s",replayWarning);
        // Keep the playfield clear after the initial notice. Show it again
        // throughout local results, until a save succeeds or the player leaves.
        replayWarningUntil = SDL_GetTicks() + 6000;
    }
    replayPreview = false;
    if (results) replayWarningUntil = 0;
}

void SetRoomReplaySlotsFull(bool full, const std::string& fallbackFont, bool results, int locale) {
    SetReplayWarning(full ? fullSlotMessages[RoomLocale(locale)] : nullptr, fallbackFont, results);
}

void SetRoomReplaySlotsBusy(const std::string& fallbackFont, bool results, int locale) {
    SetReplayWarning(busySlotMessages[RoomLocale(locale)], fallbackFont, results);
}

void SetWaitingForPeer(bool waiting) {
    SetWaitingForPeer(waiting,false);
}

void SetWaitingForPeer(bool waiting, bool exitShortcut) {
    if (waiting == waitingForPeer && exitShortcut == earlyExitShortcut) return;
    waitingForPeer = waiting;
    earlyExitShortcut = exitShortcut;
    if (!ShowWaitBanner()) leaveButton = {};
    if (!waiting && !exitShortcut) {
        // The HUD may have no visible frame between recovery and a second
        // stall. A release from this wait must not activate the same button.
        if (finger || mouse) overlay.SuspendInput();
        waitPanel.Resume();
    }
}

void SetRoomMatchStats(std::optional<MatchStats> stats) {
    matchStats.Update(stats);
}

void SetRoomPeerLink(unsigned remoteSeat, PeerHudStatus status, std::optional<unsigned> lossPermille) {
    if (remoteSeat >= peers.size()) return;
    auto& peer = peers[remoteSeat];
    if (!peer) peer.emplace();
    peer->status = std::move(status);
    peer->lossPermille = lossPermille;
}

void ClearRoomPeerLinks() {
    peers = {};
    selecting.reset();
    routeMenu = {};
}

void DetachRoomChat() {
#ifndef __EMSCRIPTEN__
    restart = {};
    voteHeld = 0;
#endif
    nav = {};
    transport = {};
    font.clear();
    host = {};
    overlay.Close();
    finger.reset();
    mouse.reset();
    hits = {};
    composer = {};
    view = {};
    matchStats.Update({});
    waitPanel.CancelInput();
    waitPanel = {};
    SetWaitingForPeer(false);
    SetRoomReplaySlotsFull(false);
    SetReplayOverwrite(-1);
    ClearRoomPeerLinks();
    ready = chatAvailable = expanded = returnRequested = false;
    chat.ResetScroll();
}

void DrawRoomHud(SDL_Window* owner, int x, int y, int width, int height) {
    DrawRoomHud(owner,x,y,width,height,true);
}

void DrawRoomHud(SDL_Window* owner, int x, int y, int width, int height, bool showReplayWarning) {
    const bool available = transport.poll && transport.poll(view);
    if (chatAvailable && !available) {
        selecting.reset();
        expanded = false;
        hits = {};
        if (!waitPanel.Asking()) CancelInput();
    }
    chatAvailable = available;
    // A live match can precede the room handoff. Wait for the font path before
    // binding the window, since a failed atlas is not retried on the same host.
    if (replayNotice.until && SDL_GetTicks() >= replayNotice.until) replayNotice = {};
    const bool warningVisible = showReplayWarning && (replayNotice.hint ||
        (replayWarning && (!replayWarningUntil || SDL_GetTicks() < replayWarningUntil)));
    bool visible = chatAvailable || matchStats || ShowWaitBanner() || waitPanel.Asking() || warningVisible;
#ifndef __EMSCRIPTEN__
    visible |= restart.Visible();
#endif
    if (font.empty() || !visible) return;
    // Retry once on each new window or GL context. The room can stay
    // attached across recreation, but its old pointer captures cannot.
    if (host.Window() != owner || !host.Current()) {
        if (!host.Bind(owner)) return;
        // With chat offline, the shortcut itself can cause the very first
        // HUD draw. It has no captures from a retired window to cancel.
        if (ready || !waitPanel.Asking()) CancelInput();
        hits = {};
        std::string glyphs = "观战回房输入消息发送常用全部登录后可自由发言选择线路直连抖动丢包切换失败继续使用系统当前已至请稍后再试…→";
        glyphs += waitText;
        glyphs += leaveText;
        detail::RoomWaitPanel::AppendGlyphs(glyphs);
#ifndef __EMSCRIPTEN__
        detail::RoomRestartPanel::AppendGlyphs(glyphs);
#endif
        for (const auto* message : fullSlotPreview) glyphs += message;
        for (const auto* message : fullSlotMessages) glyphs += message;
        for (const auto* message : busySlotMessages) glyphs += message;
        for (const auto& language : replayTexts) for (const auto& text : language) {
            glyphs += text.title;
            glyphs += text.hint;
        }
        for (const auto& phrase : quickPhrases) glyphs += phrase.text;
        ready = overlay.Open(owner,font,glyphs,true);
    }
    if (!ready) return;
    int logicalW = 0, logicalH = 0, pixelW = 0, pixelH = 0;
    if (!SDL_GetWindowSize(owner,&logicalW,&logicalH) ||
        !SDL_GetWindowSizeInPixels(owner,&pixelW,&pixelH) || pixelW<=0 || pixelH<=0) return;
    const float sx = float(logicalW)/pixelW, sy = float(logicalH)/pixelH;
    canvas = {{x*sx,y*sy},{(x+width)*sx,(y+height)*sy}};
    scale = std::clamp(std::min(width*sx/640,height*sy/480),.65f,2.f);
    if (warningVisible) overlay.Draw([] { Draw(true); },PrepareNavigation);
    else overlay.Draw([] { Draw(false); },PrepareNavigation);
}

std::optional<bool> RoomHudReady() {
    if (!host.Current()) return std::nullopt;
    return ready;
}

bool RoomMenuOpen() {
    if (waitPanel.Asking()) return true;
#ifndef __EMSCRIPTEN__
    if (restart.WantsInput()) return true;
#endif
    return ready && chatAvailable && (expanded || selecting);
}

std::uint16_t FilterRoomMenuInput(std::uint16_t held, RoomMenuBindings bindings) {
    if (waitPanel.Asking()) {
        nav.keys = bindings;
        const auto previous = std::exchange(nav.previous,held);
        nav.held = nav.pressed = 0;
        nav.active = true;
        waitPanel.Navigate(held,held & ~previous,bindings);
        return 0;
    }
#ifndef __EMSCRIPTEN__
    if (restart.WantsInput() && !expanded && !selecting) {
        // The HUD can arrive before chat or the first rendered frame. Own
        // local input immediately, but require a visible, released button.
        nav.keys = bindings;
        const auto previous = std::exchange(nav.previous,held);
        nav.held = nav.pressed = 0;
        nav.active = false;
        voteHeld = held;
        restart.Navigate(held,held & ~previous,bindings);
        return 0;
    }
    // A held choice must not become a shot, a chat action or a menu cancel.
    voteHeld &= held;
    held &= ~voteHeld;
#endif
    // Losing chat closes the menu while peer input can continue. Run the
    // same release gate on that transition as on an explicit close.
    nav.keys = bindings;
    const auto previous = std::exchange(nav.previous,held);
    const bool wasOpen = std::exchange(nav.active,RoomMenuOpen());
    if (nav.active != wasOpen) {
        // Require release when switching input owners, including a held shot.
        nav.blocked = previous;
        nav.held = nav.pressed = 0;
    }
    nav.blocked &= held;
    held &= ~nav.blocked;
    if (!nav.active) return held;
    if (composer.editing) {
        nav.blocked |= held;
        nav.held = nav.pressed = 0;
    } else if (held & bindings.cancel) {
        selecting.reset();
        expanded = false;
        chat.ResetScroll();
        nav.held = nav.pressed = 0;
    } else {
        nav.held = held & (bindings.up | bindings.down | bindings.left | bindings.right | bindings.confirm);
        nav.pressed |= nav.held & ~previous;
    }
    return 0;
}

bool HandleRoomChatEvent(const SDL_Event& event) {
    auto* window = host.Window();
    if (!ready || !window) return false;
    const auto id = SDL_GetWindowID(window);
    bool active = chatAvailable || ShowWaitBanner() || waitPanel.Asking() || finger || mouse;
#ifndef __EMSCRIPTEN__
    if ((event.type == SDL_EVENT_WINDOW_FOCUS_GAINED && event.window.windowID == id) ||
        event.type == SDL_EVENT_DID_ENTER_FOREGROUND) restart.Focus(true);
    if ((event.type == SDL_EVENT_WINDOW_FOCUS_LOST && event.window.windowID == id) ||
        event.type == SDL_EVENT_WILL_ENTER_BACKGROUND) restart.Focus(false);
    active |= restart.Visible();
    if (expanded || selecting) restart.Disarm();
#endif
    if (!active) return false;
    if ((event.type == SDL_EVENT_WINDOW_FOCUS_LOST && event.window.windowID == id) ||
        event.type == SDL_EVENT_WILL_ENTER_BACKGROUND) {
        selecting.reset();
        expanded = false;
        CancelInput();
        return false;
    }
    if ((event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP) &&
        event.key.windowID && event.key.windowID != id) return false;
    if (waitPanel.Asking() && (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP)) {
#ifndef EAGLER_WEB_ROOM_HUD
        // Desktop menu actions use the mapped physical state. Avoid also
        // latching the key as a short press for the next gameplay sample.
        if (nav.keys.confirm)
            return event.type == SDL_EVENT_KEY_DOWN &&
                !(event.key.mod & (SDL_KMOD_ALT | SDL_KMOD_CTRL | SDL_KMOD_GUI));
        if (event.type == SDL_EVENT_KEY_UP && event.key.scancode >= SDL_SCANCODE_F7 &&
            event.key.scancode <= SDL_SCANCODE_F12) return false;
        if (event.type == SDL_EVENT_KEY_DOWN) input::Keyboard().CaptureTextKey(event.key.scancode);
#endif
        if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat &&
            !(event.key.mod & (SDL_KMOD_ALT | SDL_KMOD_CTRL | SDL_KMOD_GUI)))
            waitPanel.KeyDown(event.key.scancode);
        return true;
    }
    if (chatAvailable && !composer.editing &&
        (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP)) {
        const auto key = event.key.scancode;
        if (nav.keys.confirm && BoundToGame(key)) return false;
        if (event.type == SDL_EVENT_KEY_UP && (key == SDL_SCANCODE_LALT || key == SDL_SCANCODE_RALT)) {
#ifndef __EMSCRIPTEN__
            if (eagler::input::Keyboard().FullscreenShortcut(event)) return true;
#endif
            selecting.reset();
            expanded = !expanded;
            if (!expanded) CancelInput();
            return true;
        }
        const bool press = event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat;
        if (key == SDL_SCANCODE_TAB && !(event.key.mod & (SDL_KMOD_ALT | SDL_KMOD_CTRL | SDL_KMOD_GUI))) {
            for (unsigned seat = 0; seat < peers.size(); ++seat) {
                if (!peers[seat] || !peers[seat]->hit.max.x || (selecting && *selecting != seat)) continue;
                if (press) ToggleRoutes(seat);
                return true;
            }
        }
        if (selecting) {
            if (!nav.keys.confirm && key == SDL_SCANCODE_ESCAPE) {
                if (press) selecting.reset();
                return true;
            }
            if (key >= SDL_SCANCODE_1 && key < SDL_SCANCODE_1 + pageSize) {
                if (press) ChooseRoute(firstRoute + key - SDL_SCANCODE_1);
                return true;
            }
            if (key == SDL_SCANCODE_PAGEUP || key == SDL_SCANCODE_PAGEDOWN) {
                if (press && key == SDL_SCANCODE_PAGEUP && firstRoute) firstRoute -= pageSize;
                if (press && key == SDL_SCANCODE_PAGEDOWN &&
                    firstRoute + pageSize < peers[*selecting]->choices.ids.size()) firstRoute += pageSize;
                return true;
            }
        }
    }
    if (expanded && !composer.editing && (event.type == SDL_EVENT_KEY_DOWN || event.type == SDL_EVENT_KEY_UP)) {
        const auto key = event.key.scancode;
        if (!nav.keys.confirm && (key == SDL_SCANCODE_LEFT || key == SDL_SCANCODE_RIGHT)) {
            if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) {
                if (key == SDL_SCANCODE_LEFT && composer.page) --composer.page;
                if (key == SDL_SCANCODE_RIGHT && composer.page * ChatComposer::slots < quickPhrases.size())
                    ++composer.page;
            }
            return true;
        }
        if (key >= SDL_SCANCODE_1 && key <= SDL_SCANCODE_9) {
            if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat)
                ChoosePhrase(static_cast<unsigned>(key - SDL_SCANCODE_1));
            return true;
        }
        if (!nav.keys.confirm && key == SDL_SCANCODE_ESCAPE && event.type == SDL_EVENT_KEY_DOWN) {
            expanded = false;
            CancelInput();
            return true;
        }
    }
    if (event.type == SDL_EVENT_FINGER_DOWN || event.type == SDL_EVENT_FINGER_UP ||
        event.type == SDL_EVENT_FINGER_MOTION || event.type == SDL_EVENT_FINGER_CANCELED) {
        if ((event.tfinger.windowID && event.tfinger.windowID != id) || event.tfinger.touchID == SDL_MOUSE_TOUCHID)
            return false;
        int width = 0, height = 0;
        if (!SDL_GetWindowSize(window,&width,&height)) return false;
        const float x = event.tfinger.x * width, y = event.tfinger.y * height;
        const auto contact = std::pair{event.tfinger.touchID,event.tfinger.fingerID};
        if (event.type == SDL_EVENT_FINGER_DOWN && !finger && !mouse &&
            (waitPanel.Asking() ? waitPanel.BeginPointer(x,y) : OpenRouteAt(x,y) || HitsChat(x,y))) finger = contact;
        const bool up = event.type == SDL_EVENT_FINGER_UP || event.type == SDL_EVENT_FINGER_CANCELED;
        if (finger == contact && waitPanel.UpdatePointer(x,y,up,event.type == SDL_EVENT_FINGER_CANCELED)) {
            if (up) finger.reset();
            return true;
        }
        if (waitPanel.Asking()) return true;
#ifndef __EMSCRIPTEN__
        if (event.type == SDL_EVENT_FINGER_DOWN && !finger && !mouse && restart.BeginPointer(x,y)) finger = contact;
        if (finger == contact && restart.UpdatePointer(x,y,up,event.type == SDL_EVENT_FINGER_CANCELED)) {
            if (up) finger.reset();
            return true;
        }
#endif
        if (finger != contact) return false;
        SDL_Event pointer{};
        if (event.type == SDL_EVENT_FINGER_MOTION) {
            pointer.type = SDL_EVENT_MOUSE_MOTION;
            pointer.motion.windowID = id;
            pointer.motion.x = x;
            pointer.motion.y = y;
        } else {
            pointer.type = event.type == SDL_EVENT_FINGER_DOWN ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
            pointer.button.windowID = id;
            pointer.button.button = SDL_BUTTON_LEFT;
            // A cancelled touch must not click the button under the finger.
            pointer.button.x = event.type == SDL_EVENT_FINGER_CANCELED ? -1.f : x;
            pointer.button.y = event.type == SDL_EVENT_FINGER_CANCELED ? -1.f : y;
            if (pointer.type == SDL_EVENT_MOUSE_BUTTON_UP) finger.reset();
        }
        return overlay.HandleEvent(pointer);
    }
    if (event.type == SDL_EVENT_MOUSE_MOTION) {
        const auto& move = event.motion;
        if (finger || move.windowID != id || move.which == SDL_TOUCH_MOUSEID ||
            (mouse && mouse != move.which)) return false;
        if ((mouse && waitPanel.UpdatePointer(move.x,move.y,false)) || waitPanel.Asking()) return true;
#ifndef __EMSCRIPTEN__
        if (mouse && restart.UpdatePointer(move.x,move.y,false)) return true;
#endif
        overlay.HandleEvent(event);
        return mouse.has_value() || HitsChat(move.x,move.y);
    }
    if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN || event.type == SDL_EVENT_MOUSE_BUTTON_UP) {
        const auto& button = event.button;
        if (finger || button.windowID != id || button.which == SDL_TOUCH_MOUSEID || button.button != SDL_BUTTON_LEFT)
            return false;
        if (mouse && mouse != button.which) return false;
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && !mouse &&
            (waitPanel.Asking() ? waitPanel.BeginPointer(button.x,button.y) :
             OpenRouteAt(button.x,button.y) || HitsChat(button.x,button.y))) mouse = button.which;
        const bool up = event.type == SDL_EVENT_MOUSE_BUTTON_UP;
        if (mouse && waitPanel.UpdatePointer(button.x,button.y,up)) {
            if (up) mouse.reset();
            return true;
        }
        if (waitPanel.Asking()) return true;
#ifndef __EMSCRIPTEN__
        if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN && !mouse && restart.BeginPointer(button.x,button.y)) mouse = button.which;
        if (mouse && restart.UpdatePointer(button.x,button.y,up)) {
            if (up) mouse.reset();
            return true;
        }
#endif
        const bool owned = mouse.has_value();
        if (event.type == SDL_EVENT_MOUSE_BUTTON_UP) mouse.reset();
        overlay.HandleEvent(event);
        return owned;
    }
    if (event.type == SDL_EVENT_MOUSE_WHEEL) {
        const auto& wheel = event.wheel;
        if (waitPanel.Asking()) return wheel.windowID == id;
        return wheel.windowID == id && HitsChat(wheel.mouse_x,wheel.mouse_y) && overlay.HandleEvent(event);
    }
    return composer.editing && overlay.HandleEvent(event);
}

bool RoomAbandonPromptOpen() { return waitPanel.Asking(); }

#ifdef EAGLER_WEB_ROOM_HUD
bool RoomChatExpanded() { return expanded; }
bool TakeRoomAbandonRequest() { return waitPanel.Take(); }
void RoomAbandonFailed() { waitPanel.Resolve(false); }

// The launcher can own contacts before they reach SDL. Keep its finger IDs
// separate from contacts reported directly by the canvas.
constexpr SDL_TouchID browserForwardedTouch = static_cast<SDL_TouchID>(-3);

bool HandleBrowserRoomTouch(unsigned type, int id, float x, float y) {
    auto* window = host.Window();
    if (!ready || !window || (!chatAvailable && !waitingForPeer && !finger) || type > 3) return false;
    constexpr SDL_EventType events[]{SDL_EVENT_FINGER_DOWN,SDL_EVENT_FINGER_MOTION,SDL_EVENT_FINGER_UP,SDL_EVENT_FINGER_CANCELED};
    SDL_Event event{};
    event.tfinger.type = events[type];
    event.tfinger.windowID = SDL_GetWindowID(window);
    event.tfinger.touchID = browserForwardedTouch;
    event.tfinger.fingerID = static_cast<SDL_FingerID>(id);
    event.tfinger.x = x;
    event.tfinger.y = y;
    return HandleRoomChatEvent(event);
}

void CancelBrowserRoomTouch() {
    if (finger && finger->first == browserForwardedTouch) CancelInput();
}
#endif

bool RoomChatCapturesKeyboard() { return composer.editing && host.Window(); }

bool RequestRoomReturnIfWaiting() {
    if (waitPanel.Pending() || waitPanel.Asking()) return true;
    if (!waitingForPeer && !earlyExitShortcut) return false;
    expanded = composer.editing = false;
    selecting.reset();
    chat.ResetScroll();
    nav.held = nav.pressed = 0;
    leaveButton = {};
#ifndef __EMSCRIPTEN__
    restart.Disarm();
#endif
    waitPanel.Ask(RoomLocale(-1),nav.keys.confirm != 0);
    return true;
}

bool TakeRoomReturnRequest() {
    if (std::exchange(returnRequested,false)) return true;
    if (!transport.abandon) return false;
    // A different player may have ended the run while our game transport
    // was offline. The host can also deliver that decision on a normal poll.
    const auto reply = transport.abandon(waitPanel.Take());
    if (!reply) return false;
    waitPanel.Resolve(*reply);
    return *reply;
}
}
