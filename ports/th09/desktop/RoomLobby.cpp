#include <cstdio>
#include "RoomLobby.hpp"
#include "Host.hpp"
#include <eagler/netplay/NativeLobby.hpp>
#include <eagler/netplay/NativeHttp.hpp>
#include <chrono>
#include <future>
#include <thread>

#include <SDL3/SDL_stdinc.h>
#include <algorithm>
#include <array>
#include <random>
#include <string_view>

namespace th09::desktop {
namespace {
using Json = nlohmann::json;
using Netplay::NativeLobby;

constexpr std::array<const char*,4> routes{"auto","direct","swarm","turn"};
constexpr std::string_view memberCharacters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

template<class T>
T field(const Json& object, const char* key, T fallback) {
    if (!object.is_object()) return fallback;
    try { return object.value(key,fallback); }
    catch (const Json::exception&) { return fallback; }
}

std::string environment(const char* key) {
    const auto* value = SDL_getenv(key);
    return value ? value : "";
}

std::string site() {
    auto value = environment("EAGLER_TH09_SITE");
    return value.empty() ? "https://touhouonline.com" : value;
}

std::string makeId() {
    constexpr char hex[] = "0123456789abcdef";
    std::random_device random;
    std::string value(32, '0');
    for (char& c : value) c = hex[random() & 15];
    return value;
}

bool validMember(std::string_view value) {
    return value.size() >= 8 && value.size() <= 64 && value.find_first_not_of(memberCharacters) == std::string_view::npos;
}

std::string query(std::string_view url, std::string_view name) {
    auto offset = url.find('?');
    if (offset == std::string_view::npos) return {};
    url.remove_prefix(offset + 1);
    while (!url.empty()) {
        const auto separator = url.find('&');
        const auto pair = url.substr(0, separator);
        const auto equals = pair.find('=');
        if (equals != std::string_view::npos && pair.substr(0,equals) == name)
            return std::string(pair.substr(equals + 1));
        if (separator == std::string_view::npos) break;
        url.remove_prefix(separator + 1);
    }
    return {};
}

class LobbyRatings final : public NativeLobby::Extension {
    using Clock = std::chrono::steady_clock;
    std::future<Json> ratingRequest;
    std::vector<std::string> ratingPlayers;
    Clock::time_point nextRatingCheck{};
    bool stale = false;

public:
    bool IsNotification(std::string_view type) const override { return type == "th09-rating"; }

    void Reset(Json& view) override {
        view.erase("ratings");
        ratingPlayers.clear();
        stale = true;
    }

    bool Refresh(Json& view, const std::string& site) override {
        using namespace std::chrono_literals;
        const auto now = Clock::now();
        const auto& current = view["room"];
        if (!current.contains("seats") || !current["seats"].is_array()) return false;
        std::vector<std::string> players;
        for (const auto& seat : current["seats"]) {
            if (!seat.is_object() || !seat.contains("profile") || !seat["profile"].is_object()) continue;
            const auto user = seat["profile"].find("username");
            if (user == seat["profile"].end() || !user->is_string()) continue;
            const auto& name = user->get_ref<const std::string&>();
            if (!name.empty() && name.size() <= 32 &&
                name.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_.-") == std::string::npos)
                players.push_back(name);
        }
        if (ratingRequest.valid()) {
            if (ratingRequest.wait_for(0s) != std::future_status::ready) return false;
            Json result;
            try { result = ratingRequest.get(); }
            catch (const std::exception&) { std::fputs("Could not refresh ratings\n", stderr); }
            if (!stale && players == ratingPlayers && result.is_object()) {
                view["ratings"] = std::move(result);
                return true;
            }
        }
        if (players.empty() || (players == ratingPlayers && now < nextRatingCheck)) return false;
        ratingPlayers = players;
        stale = false;
        nextRatingCheck = now + 30s;
        std::packaged_task<Json()> request([site, players = std::move(players)] {
            Netplay::NativeHttpRequest config;
            config.url = site + "/api/v1/th09/ratings?cards=";
            for (size_t i = 0; i < players.size(); ++i) {
                if (i) config.url += "%2C";
                config.url += players[i];
            }
            config.responseLimit = 1024 * 1024;
            config.useProxy = site.rfind("https://",0) == 0;
            config.connectTimeoutMs = 2000;
            config.timeoutMs = 5000;
            const auto response = Netplay::GetNativeHttp(config);
            if (!response.complete || response.status != 200) return Json{};
            const auto result = Json::parse(response.body,nullptr,false);
            if (!result.is_object() || !result.contains("players") || !result["players"].is_object()) return Json{};
            auto ratings = Json::object();
            for (const auto& name : players) {
                const auto item = result["players"].find(name);
                if (item != result["players"].end() && item->is_object() && item->contains("rating") &&
                    (*item)["rating"].is_number_integer())
                    ratings[name] = (*item)["rating"];
            }
            return ratings;
        });
        auto pending = request.get_future();
        try {
            std::thread(std::move(request)).detach();
            ratingRequest = std::move(pending);
        } catch (const std::system_error&) {
            std::fputs("Could not start rating request\n", stderr);
        }
        return false;
    }
};

NativeLobby::Config lobbyConfig(std::string relay, std::string client, std::string member) {
    NativeLobby::Config config{std::move(relay),"th09mp",std::move(client),std::move(member),2,site()};
    config.extension = std::make_shared<LobbyRatings>();
    return config;
}
}

RoomLobby& room_lobby() {
    static RoomLobby lobby;
    return lobby;
}

RoomLobby::RoomLobby() = default;
RoomLobby::~RoomLobby() = default;

bool RoomLobby::CanSignIn() const { return service && service->CanSignIn(); }

bool RoomLobby::SignIn(std::string identity, std::string password) {
    return service && service->SignIn(std::move(identity),std::move(password));
}

bool RoomLobby::Open() {
    if (service) return true;
    auto relay = environment("EAGLER_DESKTOP_RELAY");
    if (relay.empty()) {
        auto accountSite = site();
        if (!accountSite.empty() && accountSite.back() == '/') accountSite.pop_back();
        if (accountSite == "https://touhouonline.com") relay = "wss://relay.touhouonline.com/";
        else if (accountSite == "https://test.touhouonline.com") relay = "wss://relay.test.touhouonline.com/";
    }
    if (relay.empty()) return false;
    service = std::make_unique<NativeLobby>(lobbyConfig(std::move(relay),makeId(),makeId()));
    return true;
}

void RoomLobby::Close() {
    service.reset();
    snapshot = nullptr;
    lastRun = {};
    directStart.clear();
    startUpdate = false;
    initialRoute = 0;
}

bool RoomLobby::Poll() {
    if (!service) return false;
    auto next = service->TakeSnapshot();
    if (!next.is_object()) return false;
    snapshot = std::move(next);
    startUpdate = true;
    return true;
}

int RoomLobby::LocalSeat(const Json& room) const {
    if (!service || !room.is_object()) return -1;
    const auto roster = room.find("seats");
    if (roster == room.end() || !roster->is_array()) return -1;
    for (size_t i = 0; i < roster->size(); ++i) {
        const auto& seat = (*roster)[i];
        if (field(seat,"clientId",std::string{}) == service->Settings().client) return static_cast<int>(i);
    }
    return -1;
}

void RoomLobby::Send(Json action) {
    if (!service || !action.is_object()) return;
    const auto type = field(action,"type",std::string{});
    if (type == "leave" || type == "create") lastRun = {};
    if (type == "leave" || type == "create" || type == "join") startUpdate = false;
    service->Send(std::move(action));
}

void RoomLobby::Adopt(const Json& options) {
    if (!options.is_object() || options.contains("udp")) return;
    const auto url = field(options,"netplayUrl",std::string{});
    const auto client = field(options,"lobbyClientId",std::string{});
    const auto member = query(url,"member"), id = query(url,"room");
    if (id.rfind("th09mp-",0) || !validMember(client) || !validMember(member)) return;
    const auto code = id.substr(7), instance = query(url,"roomInstance");
    const auto run = std::make_tuple(code,instance,field(options,"run",0u));
    if (service && run == lastRun && client == service->Settings().client) return;
    const auto ticket = options.find("roomHandoffTicket");
    if (ticket != options.end()) {
        service = NativeLobby::AdoptGameRoom("th09mp",url,client,ticket->get<std::string>(),{},
            std::make_shared<LobbyRatings>(),site());
        snapshot = nullptr;
        startUpdate = false;
        lastRun = run;
        return;
    }
    auto relay = url.substr(0,url.find('?'));
    if (relay.rfind("ws://",0) && relay.rfind("wss://",0)) return;
    service = std::make_unique<NativeLobby>(lobbyConfig(std::move(relay),client,member));
    snapshot = nullptr;
    startUpdate = false;
    lastRun = run;
    Json join = {{"type","join"},{"code",code},{"spectator",field(options,"netplaySpectator",false)}};
    if (!instance.empty()) join["roomInstance"] = instance;
    service->Send(std::move(join));
}

void RoomLobby::QueueDirectStart(bool host, const std::string& endpoint) {
    directStart = Json{{"udp",{{"host",host},{"endpoint",endpoint}}}}.dump();
}

void RoomLobby::SetInitialRoute(unsigned route) {
    if (route < routes.size()) initialRoute = route;
}

std::string_view RoomLobby::PreferredRoute() const { return routes[initialRoute]; }

std::optional<RoomLobby::Start> RoomLobby::TakeStart() {
    if (!directStart.empty()) return Start{std::exchange(directStart,{}),{}};
    if (!service || !std::exchange(startUpdate,false) || !snapshot.is_object()) return std::nullopt;
    const auto room = field(snapshot,"room",Json{}), start = field(snapshot,"start",Json{});
    if (!room.is_object() || !start.is_object() || field(room,"phase",std::string{}) == "lobby") return std::nullopt;
    const auto serial = field(start,"serial",0u);
    const bool spectator = field(start,"spectator",false);
    const int seat = LocalSeat(room);
    const auto viewers = room.find("spectators");
    const bool watching = viewers != room.end() && viewers->is_array() &&
        std::any_of(viewers->begin(),viewers->end(),[&](const Json& viewer) {
            return field(viewer,"clientId",std::string{}) == service->Settings().client;
        });
    if (spectator != watching || (spectator && seat >= 0)) return std::nullopt;
    const int side = spectator ? 0 : seat;
    const auto code = field(snapshot,"code",std::string{});
    const auto instance = field(room,"roomInstance",std::string{});
    if (!serial || side < 0 || side > 1 || code.size() < 4 || code.size() > 8 ||
        code.find_first_not_of("0123456789") != std::string::npos) return std::nullopt;
    // Adopt may already know the run before this socket's first snapshot.
    // Only two distinct, known instances let a reused code restart the counter.
    const auto& [lastCode,lastInstance,lastSerial] = lastRun;
    if (code == lastCode && serial <= lastSerial &&
        (instance.empty() || lastInstance.empty() || instance == lastInstance)) return std::nullopt;
    lastRun = {code,instance,serial};
    try {
        const auto& config = service->Settings();
        const auto& runtime = room_runtime();
        if (field(room,"runtimeGeneration",std::string{}) != runtime.runtimeGeneration)
            return Start{{},"房间与本机联机版本不一致"};
        const auto url = config.relay + (config.relay.find('?') == std::string::npos ? "?" : "&") +
            "room=th09mp-" + code + (instance.empty() ? "" : "&roomInstance=" + instance) +
            "&run=" + std::to_string(serial) +
            "&member=" + config.member + "&runtimeGeneration=" + runtime.runtimeGeneration;
        const auto gameplay = url + (spectator ? "&spectator=" + config.client : "&player=" + std::to_string(side));
        const auto signal = gameplay + "&players=2" + (spectator ? "" : "&signal=1");
        auto options = room_start_options(room,serial,side,spectator,code,config.client,gameplay,signal);
        options["netplayInitialRoute"] = PreferredRoute();
        return Start{options.dump(),{}};
    } catch (const std::exception& error) {
        return Start{{},error.what()};
    }
}

}
