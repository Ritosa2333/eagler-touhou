#include <eagler/netplay/NativeLobby.hpp>
#include <eagler/netplay/NativeRoomSocket.hpp>

#include <eagler/netplay/NativeHttp.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <future>
#include <limits>
#include <mutex>
#include <optional>
#include <random>
#include <string_view>
#include <thread>
#include <utility>
#include <vector>

namespace Netplay {
namespace {
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

std::string withQuery(const std::string& base, const std::string& parameters) {
    return base + (base.find('?') == std::string::npos ? "?" : "&") + parameters;
}

std::string origin(const std::string& url) {
    const auto scheme = url.find("://");
    if (scheme == std::string::npos) return {};
    return url.substr(0, url.find_first_of("/?#", scheme + 3));
}

bool trustedRelay(const NativeLobby::Config& config) {
    const auto site = origin(config.site);
    const auto relay = origin(config.relay);
    if (site == "https://touhouonline.com") return relay == "wss://relay.touhouonline.com" || relay == "wss://touhouonline.com";
    if (site == "https://test.touhouonline.com") return relay == "wss://relay.test.touhouonline.com" || relay == "wss://test.touhouonline.com";
    return site.rfind("http://127.0.0.1:", 0) == 0 && relay == "ws://" + site.substr(7);
}

bool canSignIn(const NativeLobby::Config& config) {
    return trustedRelay(config) && (origin(config.site).rfind("https://", 0) == 0 || config.allowLocalAccountTest);
}

NativeHttpResponse sessionRequest(NativeHttpSession& session, const std::string& site, const char* path, const std::string& body) {
    NativeHttpRequest request;
    request.url = site;
    request.fixedPath = path;
    request.body = body;
    request.headers = {"Content-Type: application/json", "Origin: " + site};
    request.responseLimit = 40 * 1024;
    request.useProxy = site.rfind("https://", 0) == 0;
    request.connectTimeoutMs = 2000;
    request.timeoutMs = 8000;
    return session.Post(request);
}

struct SignInResult {
    std::shared_ptr<NativeHttpSession> session;
    std::string issue;
};

struct SignInInput { std::string identity, password; };

SignInResult signIn(const std::string& site, const std::string& identity, std::string password) {
    const bool email = identity.find('@') != std::string::npos;
    Json credentials{{email ? "email" : "username", identity}, {"password", std::move(password)}, {"rememberMe", false}};
    auto body = credentials.dump(-1, ' ', false, Json::error_handler_t::replace);
    auto& secret = credentials["password"].get_ref<std::string&>();
    std::fill(secret.begin(), secret.end(), '\0');
    auto session = std::make_shared<NativeHttpSession>(site);
    const auto response = sessionRequest(*session, site, email ? "/api/auth/sign-in/email" : "/api/auth/sign-in/username", body);
    std::fill(body.begin(), body.end(), '\0');
    if (!response.complete) return {nullptr, "无法连接账号服务，请重试。"};
    if (response.status == 401 || response.status == 403) return {nullptr, "登录失败，请检查账号和密码。"};
    if (response.status == 429) return {nullptr, "登录尝试过多，请稍后再试。"};
    const auto cookie = site == "https://test.touhouonline.com" ? "__Secure-touhou-test.session_token" :
        site.rfind("https://", 0) == 0 ? "__Secure-better-auth.session_token" : "better-auth.session_token";
    if (response.status < 200 || response.status >= 300 || !session->HasCookie(cookie))
        return {nullptr, "账号服务未建立会话，请重试。"};
    return {std::move(session), {}};
}

bool validCode(const std::string& code) {
    return code.size() >= 4 && code.size() <= 8 &&
        code.find_first_not_of("0123456789") == std::string::npos;
}

bool validQueryIdentity(std::string_view value, size_t minSize, size_t maxSize) {
    return value.size() >= minSize && value.size() <= maxSize &&
        value.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") == std::string_view::npos;
}

std::optional<std::string_view> queryValue(std::string_view query, std::string_view key) {
    while (!query.empty()) {
        const auto next = query.find('&');
        const auto pair = query.substr(0,next);
        const auto split = pair.find('=');
        if (split != std::string_view::npos && pair.substr(0,split) == key)
            return pair.substr(split + 1);
        if (next == std::string_view::npos) break;
        query.remove_prefix(next + 1);
    }
    return {};
}
} // namespace

struct NativeLobby::State {
    using Socket = std::unique_ptr<NativeRoomSocket>;

    explicit State(const Config& settings) : config(settings), thread([this] { run(); }) {}
    ~State() {
        {
            std::lock_guard<std::mutex> lock(mutex);
            stopping = true;
        }
        wake.notify_one();
        thread.join();
        close(room);
        close(directory);
    }

    void publish() {
        std::lock_guard<std::mutex> lock(mutex);
        snapshot = view;
        updated.store(true, std::memory_order_release);
    }

    static void close(Socket& socket) {
        socket.reset();
    }

    void clearRoom() {
        close(room);
        ++roomRevision;
        code.clear();
        expectedInstance.clear();
        view["code"] = "";
        view["room"] = nullptr;
        view["chat"] = Json::array();
        view.erase("start");
        if (config.extension) config.extension->Reset(view);
        view["registered"] = false;
        challenge.clear();
        handoffTicket.clear();
        {
            std::lock_guard<std::mutex> lock(mutex);
            handoffOffer.reset();
        }
        nextIdentityCheck = {};
    }

    void enter(const Json& action, const std::string& type) {
        const bool create = type == "create";
        std::string next = action.value("code", std::string{});
        if (create) {
            std::random_device entropy;
            next = std::to_string(std::uniform_int_distribution<unsigned>(10000000, 99999999)(entropy));
        }
        if (!validCode(next)) throw std::runtime_error("房间号应为 4 至 8 位数字");
        std::string instance;
        if (!create && action.contains("roomInstance")) {
            instance = action.value("roomInstance", std::string{});
            if (!validQueryIdentity(instance,1,64)) throw std::runtime_error("房间实例无效");
        }
        clearRoom();
        expectedInstance = std::move(instance);
        view.erase("roomHandoffResult");
        code = next;
        view["code"] = code;
        view["status"] = "正在进入房间…";
        autoPlayer = create;
        autoWatch = action.value("spectator", false);
        auto query = "room=" + config.product + "-" + code + "&lobby=" + config.client +
            "&member=" + config.member + "&intent=" + (create ? "create" : "join");
        if (create) query += "&visibility=public&players=" + std::to_string(config.players);
        if (!expectedInstance.empty()) query += "&roomInstance=" + expectedInstance;
        room = std::make_unique<NativeRoomSocket>(withQuery(config.relay, query));
    }

    static void send(const Socket& socket, const Json& message) {
        if (socket && socket->IsOpen()) socket->Send(message.dump());
    }

    void startSignIn(SignInInput input) {
        if (signInRequest.valid() || directAccount || view.value("registered", false)) return;
        view["accountIssue"] = "";
        view["accountSigningIn"] = true;
        std::packaged_task<SignInResult()> request([site = origin(config.site), input = std::move(input)]() mutable {
            try { return signIn(site, input.identity, std::move(input.password)); }
            catch (...) { return SignInResult{nullptr, "无法完成登录，请重试。"}; }
        });
        signInRequest = request.get_future();
        std::thread(std::move(request)).detach();
        publish();
    }

    void apply(Json action) {
        const auto type = action.value("type", std::string{});
        if (type == "redeem-room-handoff") {
            auto next = action.value("code", std::string{});
            auto ticket = action.value("ticket", std::string{});
            if (!validCode(next) || !validQueryIdentity(ticket,43,43) || !validQueryIdentity(config.product,3,32) ||
                !validQueryIdentity(config.client,8,64) || !validQueryIdentity(config.member,8,64) ||
                config.client == config.member || config.relay.empty())
                throw std::runtime_error("房间交接参数无效");
            clearRoom();
            code = std::move(next);
            handoffTicket = std::move(ticket);
            autoPlayer = autoWatch = false;
            view["code"] = code;
            view["status"] = "正在接手房间…";
            view.erase("roomHandoffResult");
            auto query = "room=" + config.product + "-" + code + "&lobby=" + config.client +
                "&member=" + config.member + "&intent=handoff";
            expectedInstance = config.adoptedInstance;
            if (!expectedInstance.empty()) query += "&roomInstance=" + expectedInstance;
            room = std::make_unique<NativeRoomSocket>(withQuery(config.relay,query));
        } else if (type == "create" || type == "join") {
            if (config.relay.empty()) throw std::runtime_error("尚未配置联机服务器");
            enter(action, type);
        } else if (type == "leave") {
            clearRoom();
            view["status"] = "";
        } else if (type == "directory") {
            browseDirectory = true;
            send(directory, {{"type", "refresh"}, {"product", config.product}});
        } else if (type == "ack-start") {
            view.erase("start");
        } else if (room && room->IsOpen()) {
            send(room, action);
        } else throw std::runtime_error("房间尚未连接");
        publish();
    }

    // The same socket carries several runs. Filter before both consumers:
    // the launcher sees callbacks, the game HUD sends using the snapshot.
    bool matchesRound(const Json& message, std::string_view type) const {
        const auto& current = view.at("room");
        const auto serial = message.find("serial");
        if (type == "quick-chat" || type == "free-chat")
            return current.contains("startSerial") && serial != message.end() &&
                serial->is_number_unsigned() && *serial == current["startSerial"];
        if (type != "state" && type != "start" && type != "spectator-start") return true;

        const auto incoming = message.find("room");
        if (incoming == message.end() || !incoming->is_object()) return false;
        // Older rooms may omit the instance throughout. Once known, it
        // cannot disappear or change until a different connection is opened.
        const auto instance = incoming->find("roomInstance");
        if (instance != incoming->end() && (!instance->is_string() ||
            !validQueryIdentity(instance->get_ref<const std::string&>(),1,64))) return false;
        if (current.contains("roomInstance")) {
            if (instance == incoming->end() || *instance != current["roomInstance"]) return false;
        } else if (!expectedInstance.empty() && (instance == incoming->end() || *instance != expectedInstance))
            return false;
        const auto run = incoming->find("startSerial");
        if (run == incoming->end() || !run->is_number_unsigned() ||
            *run > std::numeric_limits<std::uint32_t>::max()) return false;
        if (type != "state" && (serial == message.end() || !serial->is_number_unsigned() || *serial != *run))
            return false;
        if (!current.contains("startSerial") || *run > current["startSerial"]) return true;
        // Returning to the lobby closes this serial. Only a new allocation
        // may leave it, while same-serial seat and settings updates continue.
        return *run == current["startSerial"] &&
            (current.value("phase",std::string{}) != "lobby" || incoming->value("phase",std::string{}) == "lobby");
    }

    void read(const Socket& socket, bool lobby) {
        for (unsigned i = 0; i < 32; ++i) {
            auto packet = socket->Receive();
            if (!packet) return;
            const auto* text = std::get_if<std::string>(&*packet);
            if (!text || text->size() > 256 * 1024) continue;
            auto message = Json::parse(*text, nullptr, false);
            if (!message.is_object() || !message.contains("type") || !message["type"].is_string()) continue;
            const auto type = message["type"].get<std::string>();
            if (lobby && !matchesRound(message,type)) continue;
            if (lobby && config.roomFrame && type != "room-handoff-ready")
                config.roomFrame(message);
            if (!lobby) {
                if (type != "directory" || !message.contains("rooms") || !message["rooms"].is_array()) continue;
                view["rooms"] = Json::array();
                for (auto& item : message["rooms"]) {
                    if (!item.is_object() || item.value("product", std::string{}) != config.product) continue;
                    view["rooms"].push_back(std::move(item));
                }
                view["directoryStatus"] = "";
            } else if (type == "error") {
                view["status"] = message.value("error", std::string("操作失败"));
            } else if (type == "room-handoff-ready") {
                auto ticket = message.value("ticket",std::string{});
                const auto owner = message.value("owner",std::string{});
                const auto serial = message.value("serial",0u);
                const auto expiresAt = message.value("expiresAt",std::int64_t{});
                if (!validQueryIdentity(ticket,43,43) || !serial || expiresAt <= 0 ||
                    (owner != "game" && owner != "lobby")) continue;
                std::lock_guard<std::mutex> lock(mutex);
                handoffOffer = RoomHandoffOffer{code,std::move(ticket),expiresAt,serial,
                    owner == "game" ? RoomOwner::Game : RoomOwner::Lobby};
                continue;
            } else if (type == "room-handoff-result") {
                const bool ok = message.value("ok",false);
                view["roomHandoffResult"] = {{"ok",ok},{"owner",message.value("owner",std::string{})},
                    {"serial",message.value("serial",0u)}};
                if (!ok) view["status"] = "房间连接交接未完成";
            } else if (type == "state" || type == "start" || type == "spectator-start") {
                if (type == "state" && challenge.empty() && trustedRelay(config)) {
                    const auto key = message.value("accountChallenge", std::string{});
                    if (!key.empty() && key.size() <= 1024) challenge = key;
                }
                auto& snapshot = view["room"];
                snapshot = std::move(message["room"]);
                view["status"] = "";
                if (type == "state" && (autoPlayer || autoWatch)) {
                    if (autoPlayer) send(room, {{"type", "take-seat"}, {"seat", 0}, {"loadout", 0}, {"nativeRuntime", true}});
                    else send(room, {{"type", "spectate"}});
                    autoPlayer = autoWatch = false;
                }
                const auto& serial = snapshot.at("startSerial");
                const auto phase = snapshot.value("phase", std::string{});
                if (phase != "lobby" && (type != "state" || phase == "starting")) {
                    view["start"] = {{"serial",serial},{"spectator",type == "spectator-start"}};
                } else if (phase == "lobby" || (view.contains("start") && view["start"]["serial"] != serial)) {
                    // Keep an unconsumed start while this run enters gameplay.
                    view.erase("start");
                }
            } else if (type == "chat-status") {
                view["registered"] = message.value("registered", false);
                if (view["registered"].get<bool>()) refreshingAccount = false;
            } else if (type == "quick-chat" || type == "free-chat" ||
                       (config.extension && config.extension->IsNotification(type))) {
                auto& chat = view["chat"];
                if (chat.size() >= 24) chat.erase(chat.begin());
                message["receivedAt"] = std::chrono::duration_cast<std::chrono::milliseconds>(
                    Clock::now().time_since_epoch()).count();
                chat.push_back(std::move(message));
            } else continue;
            publish();
        }
    }

    void pollRoomIdentity(Clock::time_point now) {
        if (identityRequest.valid()) {
            if (identityRequest.wait_for(0s) != std::future_status::ready) return;
            const auto identity = identityRequest.get();
            if (identityRoomRevision == roomRevision && identityAccountRevision == accountRevision && identity.is_object()) {
                const auto ticket = identity.value("ticket", std::string{});
                if (!ticket.empty() && ticket.size() <= 4096) {
                    send(room, {{"type","account-nickname"},{"ticket",ticket}});
                    challenge.clear();
                    refreshingAccount = false;
                } else if (directAccount && identity.value("expired", false)) {
                    directAccount.reset();
                    view["accountSignedIn"] = false;
                    view["accountIssue"] = "登录已过期，请重新登录。";
                    publish();
                }
            }
        }
        if (challenge.empty() || !directAccount || now < nextIdentityCheck ||
            (nextIdentityCheck != Clock::time_point{} && (!refreshingAccount || now >= accountDeadline))) return;

        nextIdentityCheck = now + 2500ms;
        identityRoomRevision = roomRevision;
        identityAccountRevision = accountRevision;
        // The request owns its session so it can finish after the room closes.
        std::packaged_task<Json()> request([key = challenge, account = directAccount, site = origin(config.site)] {
            const auto response = sessionRequest(*account, site, "/api/v1/me/room-nickname", Json{{"challenge", key}}.dump());
            if (response.complete && response.status == 401) return Json{{"expired", true}};
            if (response.complete && response.status == 200) return Json::parse(response.body, nullptr, false);
            return Json{};
        });
        identityRequest = request.get_future();
        std::thread(std::move(request)).detach();
    }

    void pump() {
        if (signInRequest.valid() && signInRequest.wait_for(0s) == std::future_status::ready) {
            auto result = signInRequest.get();
            directAccount = std::move(result.session);
            ++accountRevision;
            nextIdentityCheck = {};
            refreshingAccount = bool(directAccount);
            accountDeadline = Clock::now() + 2min;
            view["accountSigningIn"] = false;
            view["accountSignedIn"] = bool(directAccount);
            view["accountIssue"] = std::move(result.issue);
            publish();
        }
        if (config.relay.empty()) return;
        const auto now = Clock::now();
        if (config.extension && view["room"].is_object() && canSignIn(config) &&
            config.extension->Refresh(view, origin(config.site))) publish();
        if (directory && directory->IsClosed()) {
            close(directory);
            directoryOpen = false;
            view["directoryStatus"] = "大厅正在重连…";
            directoryRetry = now + 1s;
            publish();
        }
        if (browseDirectory && !directory && now >= directoryRetry) {
            directoryRetry = now + 2s;
            directory = std::make_unique<NativeRoomSocket>(withQuery(config.relay, "directory=1&member=" + config.member));
        }
        if (directory) {
            if (!directoryOpen && directory->IsOpen()) {
                directoryOpen = true;
                send(directory, {{"type", "refresh"}, {"product", config.product}});
            }
            read(directory, false);
        }
        if (room) {
            if (!handoffTicket.empty() && room->IsOpen()) {
                send(room,{{"type","complete-room-handoff"},{"ticket",handoffTicket}});
                handoffTicket.clear();
            }
            read(room, true);
            if (room->IsClosed()) {
                clearRoom();
                if (config.roomFrame) config.roomFrame(nullptr);
                if (view["status"].get<std::string>().empty()) view["status"] = "已离开房间";
                publish();
            } else if (room->IsOpen()) pollRoomIdentity(now);
        }
    }

    void run() {
        if (!browseDirectory) view["directoryStatus"] = "";
        else if (config.relay.empty()) view["directoryStatus"] = "尚未配置联机服务器";
        publish();
        for (;;) {
            std::deque<Json> actions;
            std::optional<SignInInput> login;
            {
                std::unique_lock<std::mutex> lock(mutex);
                wake.wait_for(lock, 15ms, [&] { return stopping || !outbound.empty() || signInInput.has_value(); });
                if (stopping) break;
                actions.swap(outbound);
                login = std::exchange(signInInput, std::nullopt);
            }
            for (auto& action : actions) {
                try { apply(std::move(action)); }
                catch (const std::exception& error) {
                    view["status"] = error.what();
                    publish();
                }
            }
            try {
                if (login) startSignIn(std::move(*login));
                pump();
            }
            catch (const std::exception& error) {
                view["status"] = error.what();
                publish();
            }
        }
    }

    const Config& config;
    std::mutex mutex;
    std::condition_variable wake;
    bool stopping = false;
    std::deque<Json> outbound;
    std::optional<SignInInput> signInInput;
    std::optional<RoomHandoffOffer> handoffOffer;
    Json snapshot;
    std::atomic_bool updated{false};
    Json view = {{"rooms", Json::array()}, {"room", nullptr}, {"chat", Json::array()},
                 {"status", ""}, {"directoryStatus", "正在连接大厅…"}, {"code", ""}};
    Socket directory, room;
    std::string code, expectedInstance, challenge, handoffTicket;
    std::future<Json> identityRequest;
    std::future<SignInResult> signInRequest;
    std::shared_ptr<NativeHttpSession> directAccount;
    std::uint64_t roomRevision = 0, identityRoomRevision = 0;
    std::uint64_t accountRevision = 0, identityAccountRevision = 0;
    bool refreshingAccount = false;
    Clock::time_point accountDeadline{}, nextIdentityCheck{};
    bool browseDirectory = config.openDirectory;
    bool directoryOpen = false;
    bool autoPlayer = false, autoWatch = false;
    Clock::time_point directoryRetry{};
    std::thread thread;
};

NativeLobby::NativeLobby(Config config) : config_(std::move(config)), state_(std::make_unique<State>(config_)) {}
NativeLobby::~NativeLobby() = default;

bool NativeLobby::CanSignIn() const { return canSignIn(config_); }

bool NativeLobby::SignIn(std::string identity, std::string password) {
    if (!CanSignIn() || identity.empty() || identity.size() > 254 || password.empty() || password.size() > 1024)
        return false;
    {
        std::lock_guard<std::mutex> lock(state_->mutex);
        if (state_->stopping || state_->signInInput) return false;
        state_->signInInput = SignInInput{std::move(identity), std::move(password)};
    }
    state_->wake.notify_one();
    return true;
}

void NativeLobby::Send(Json action) {
    {
        std::lock_guard<std::mutex> lock(state_->mutex);
        if (state_->outbound.size() >= 32) return;
        state_->outbound.push_back(std::move(action));
    }
    state_->wake.notify_one();
}

void NativeLobby::RedeemRoomHandoff(std::string code, std::string ticket) {
    Send({{"type","redeem-room-handoff"},{"code",std::move(code)},{"ticket",std::move(ticket)}});
}

std::unique_ptr<NativeLobby> NativeLobby::AdoptGameRoom(std::string_view product,
    std::string_view gameplayUrl, std::string client, std::string ticket, RoomFrame onFrame,
    std::shared_ptr<Extension> extension, std::string site) {
    const auto query = gameplayUrl.find('?');
    const auto relay = gameplayUrl.substr(0,query);
    if (query == std::string_view::npos || (relay.rfind("ws://",0) && relay.rfind("wss://",0)) ||
        !validQueryIdentity(product,3,32) || !validQueryIdentity(client,8,64) || !validQueryIdentity(ticket,43,43))
        throw std::runtime_error("房间交接参数无效");
    const auto parameters = gameplayUrl.substr(query + 1);
    const auto member = queryValue(parameters,"member").value_or("");
    const auto room = queryValue(parameters,"room").value_or("");
    const auto prefix = std::string(product) + "-";
    if (room.rfind(prefix,0) || !validQueryIdentity(member,8,64) || member == client)
        throw std::runtime_error("房间交接身份无效");
    const auto code = std::string(room.substr(prefix.size()));
    if (!validCode(code)) throw std::runtime_error("房间交接编号无效");
    Config config;
    if (const auto instance = queryValue(parameters,"roomInstance")) {
        if (!validQueryIdentity(*instance,1,64)) throw std::runtime_error("房间实例无效");
        config.adoptedInstance = *instance;
    }
    config.relay = relay;
    config.product = product;
    config.client = std::move(client);
    config.member = member;
    config.openDirectory = false;
    config.roomFrame = std::move(onFrame);
    config.extension = std::move(extension);
    config.site = std::move(site);
    auto lobby = std::make_unique<NativeLobby>(std::move(config));
    lobby->RedeemRoomHandoff(code,std::move(ticket));
    return lobby;
}

void NativeLobby::PrepareRoomHandoff(RoomOwner owner, std::uint32_t serial) {
    Send({{"type","prepare-room-handoff"},{"owner",owner == RoomOwner::Game ? "game" : "lobby"},{"serial",serial}});
}

std::optional<NativeLobby::RoomHandoffOffer> NativeLobby::TakeRoomHandoffOffer() {
    std::lock_guard<std::mutex> lock(state_->mutex);
    return std::exchange(state_->handoffOffer,std::nullopt);
}

Json NativeLobby::TakeSnapshot() {
    if (!state_->updated.load(std::memory_order_acquire)) return {};
    std::unique_lock<std::mutex> lock(state_->mutex, std::try_to_lock);
    if (!lock) return {};
    state_->updated.store(false, std::memory_order_relaxed);
    return std::exchange(state_->snapshot, nullptr);
}

} // namespace Netplay
