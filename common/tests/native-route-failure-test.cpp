#include "NativeAdaptiveRoute.hpp"
#include "NativePeerTransport.hpp"
#include <nlohmann/json.hpp>

#include <chrono>
#include <cstdio>
#include <cstring>
#include <memory>
#include <stdexcept>
#include <thread>
#include <variant>

namespace {
using Clock = std::chrono::steady_clock;
using Bytes = std::vector<std::uint8_t>;
using Json = nlohmann::json;
using namespace std::chrono_literals;
using Netplay::NativeAdaptiveRoute;
using Netplay::NativePeerTransport;
using Signal = rtc::variant<rtc::Description, rtc::Candidate>;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

std::uint32_t word(const rtc::binary& bytes, std::size_t offset) {
    std::uint32_t value = 0;
    for (unsigned i = 0; i != 4; ++i)
        value |= std::uint32_t(std::to_integer<unsigned>(bytes[offset + i])) << (8 * i);
    return value;
}

template<class Predicate> void wait(Predicate predicate, const char* message, Clock::duration timeout = 5s) {
    const auto deadline = Clock::now() + timeout;
    while (!predicate()) {
        require(Clock::now() < deadline, message);
        std::this_thread::sleep_for(1ms);
    }
}

void forward(NativePeerTransport& to, std::uint8_t seat, const Signal& signal) {
    if (const auto* description = std::get_if<rtc::Description>(&signal))
        to.SetRemoteDescription(seat, rtc::Description(std::string(*description), description->typeString()));
    else {
        const auto& candidate = std::get<rtc::Candidate>(signal);
        to.AddRemoteCandidate(seat, rtc::Candidate(candidate.candidate(), candidate.mid().empty() ? "0" : candidate.mid()));
    }
}

// The route under test plays seat 0. `reference` is the far end of its primary path and
// `standby` the far end of the surveyed path once the test answers the survey.
struct Fixture {
    const std::string tag;
    NativePeerTransport primary, reference;
    std::unique_ptr<NativePeerTransport> standby;
    NativeAdaptiveRoute route;
    const unsigned pongDelay;
    std::vector<Json> surveys;
    std::size_t relayed = 0;
    unsigned serial = 0;
    unsigned retired = 0, switches = 0, commits = 0, verifies = 0;
    unsigned sequences = 0, standbyEnvelopes = 0;
    bool sawHello = false, announced = false;
    struct Held { Clock::time_point due; unsigned id; };
    std::vector<Held> held;

    Fixture(std::string name, unsigned delay = 0)
        : tag(std::move(name)), primary(tag, 0, 2), reference(tag, 1, 2),
          route(primary, tag, 0, rtc::Configuration{}, false, true), pongDelay(delay) {
        primary.AddPeer(1);
        reference.AddPeer(0);
        route.ConfigureSurvey("turn", false,
            [this](const Json& message) { surveys.push_back(message); return true; },
            [this](std::unique_ptr<NativePeerTransport>) { ++retired; }, true);
    }

    void controlText(NativePeerTransport& far, bool primaryPath, const std::string& text) {
        if (text.rfind("etr1:", 0) != 0) return;
        const auto message = Json::parse(text.substr(5));
        const auto kind = message.value("kind", "");
        if (kind == "hello") sawHello = true;
        else if (kind == "verify") {
            ++verifies;
            require(message.at("ticket") == 1 && message.at("serial") == serial, "survey verification changed");
            const Json quality{{"kind", "quality"}, {"ticket", 1u}, {"epoch", 0u}, {"generation", serial},
                {"present", Json{{"count", 12}, {"received", 12}, {"p95", 80}}},
                {"candidate", Json{{"count", 12}, {"received", 12}, {"p95", 0}}}};
            require(far.SendText(0, true, "etr1:" + quality.dump()), "paired quality rejected");
        } else if (kind == "switch") ++switches;
        else if (kind == "commit" || kind == "committed") ++commits;
        else if (kind == "ping") {
            const auto id = message.at("id").get<unsigned>();
            const auto pong = "etr1:" + Json{{"kind", "pong"}, {"id", id}}.dump();
            if (primaryPath && pongDelay) held.push_back({Clock::now() + std::chrono::milliseconds(pongDelay), id});
            else require(far.SendText(0, false, pong), "probe reply rejected");
        } else require(kind == "pong" || kind == "pause" || kind == "ack", "route sent an unexpected control message");
    }

    void drain(NativePeerTransport& far, bool primaryPath) {
        bool control = false;
        while (const auto message = far.PollMessage(control)) {
            if (const auto* bytes = std::get_if<rtc::binary>(&*message)) {
                require(control && bytes->size() >= 8 && std::memcmp(bytes->data(), "ETR1", 4) == 0, "control envelope changed");
                const auto sequence = word(*bytes, 4);
                if (primaryPath) {
                    require(sequence == sequences + 1, "route control sequence skipped");
                    sequences = sequence;
                } else ++standbyEnvelopes;
                require(far.SendText(0, true, "etr1:" + Json{{"kind", "ack"}, {"sequence", sequence}}.dump()), "control ACK rejected");
                continue;
            }
            if (const auto* text = std::get_if<std::string>(&*message)) controlText(far, primaryPath, *text);
        }
    }

    void survey(Json message) {
        // The route only accepts unsigned JSON numbers.
        serial = message.at("serial").get<unsigned>();
        message["serial"] = serial;
        message["type"] = "rtc-standby";
        message["route"] = "direct";
        message["iceServers"] = Json::array();
        route.RelayStandby(message);
    }

    bool offers(std::size_t since) const {
        for (auto i = since; i < surveys.size(); ++i)
            if (surveys[i].value("type", "") == "rtc-standby-signal" && surveys[i].contains("description")) return true;
        return false;
    }

    bool reported(std::size_t since) const {
        for (auto i = since; i < surveys.size(); ++i)
            if (surveys[i].value("type", "") == "rtc-route-report" && surveys[i].at("quality").is_null()) return true;
        return false;
    }

    // Answers the survey with a second peer whose channel labels match the route's planned path.
    void answer() {
        standby = std::make_unique<NativePeerTransport>(tag + "-route", 1, 2);
        standby->AddPeer(0);
    }

    void pump() {
        std::uint8_t seat = 0;
        Signal signal{rtc::Candidate{}};
        while (primary.PollSignal(seat, signal)) forward(reference, 0, signal);
        while (reference.PollSignal(seat, signal)) forward(primary, 1, signal);
        drain(reference, true);
        if (standby) {
            for (; relayed != surveys.size(); ++relayed) {
                const auto& message = surveys[relayed];
                if (message.value("type", "") != "rtc-standby-signal") continue;
                if (message.contains("description"))
                    standby->SetRemoteDescription(0, rtc::Description(message.at("description").at("sdp").get<std::string>(),
                        message.at("description").at("type").get<std::string>()));
                else if (message.contains("candidate")) {
                    const auto& candidate = message.at("candidate");
                    standby->AddRemoteCandidate(0, rtc::Candidate(candidate.at("candidate").get<std::string>(),
                        candidate.value("sdpMid", std::string{"0"})));
                }
            }
            while (standby->PollSignal(seat, signal)) {
                Json message{{"type", "rtc-standby-signal"}, {"serial", serial}};
                if (const auto* description = std::get_if<rtc::Description>(&signal))
                    message["description"] = {{"type", description->typeString()}, {"sdp", std::string(*description)}};
                else {
                    const auto& candidate = std::get<rtc::Candidate>(signal);
                    message["candidate"] = {{"candidate", candidate.candidate()}, {"sdpMid", candidate.mid()}};
                }
                route.RelayStandby(message);
            }
            drain(*standby, false);
        }
        const auto now = Clock::now();
        for (auto it = held.begin(); it != held.end();)
            if (it->due <= now) {
                require(reference.SendText(0, false, "etr1:" + Json{{"kind", "pong"}, {"id", it->id}}.dump()), "delayed probe reply rejected");
                it = held.erase(it);
            } else ++it;
        route.Pump(true);
    }

    void open() {
        wait([&] { pump(); return primary.IsOpen() && reference.IsOpen() && sawHello; }, "primary path did not open");
        require(reference.SendText(0, true, "etr1:" + Json{{"kind", "hello"}, {"enabled", true},
            {"switching", true}, {"pairedQuality", true}}.dump()), "hello rejected");
        wait([&] { pump(); return route.ActiveRtt().has_value(); }, "primary path probes were not answered");
    }

    // An application message still crosses the primary path in both directions, in order.
    void oldLine(std::uint8_t marker, unsigned leastRtt = 0) {
        require(&route.Active() == &primary && route.ActivePathEpoch() == 0, "route left the primary path");
        require(!route.Failed() && !route.Recovering() && !route.Stalled(), "route reported a failure");
        const auto rtt = route.ActiveRtt();
        require(route.HasLatencyProbes() && rtt && *rtt >= leastRtt && *rtt < 1000 && !route.ProbesUnanswered(),
            "primary path stopped answering probes");
        const Bytes payload{0x5a, marker};
        const auto before = sequences;
        require(reference.SendControl(payload.data(), payload.size()), "application message rejected");
        wait([&] {
            pump();
            Bytes packet;
            if (!route.Poll(&packet)) return false;
            require(packet == payload && route.SendControl(packet.data(), packet.size()), "route changed application bytes");
            return true;
        }, "application message did not cross the old line");
        wait([&] { pump(); return sequences == before + 1; }, "route control did not stay on the old line");
        require(standbyEnvelopes == 0, "route control moved to another path");
    }
};

// A standby path that cannot be created is reported and the primary path is untouched.
void uncreatableStandby() {
    // The planned path is created as tag + "-route", which this tag makes invalid.
    Fixture fixture("route-failure-test-longtag-0000");
    fixture.open();
    fixture.survey({{"serial", 1}, {"phase", "measure"}});
    fixture.pump();
    require(fixture.reported(0), "uncreated standby path was not reported");
    require(!fixture.offers(0) && fixture.retired == 0, "uncreated standby path offered a connection");
    const auto reports = fixture.surveys.size();
    fixture.survey({{"serial", 2}, {"phase", "select"}});
    fixture.pump();
    require(fixture.surveys.size() == reports, "select-phase standby path was reported");
    for (unsigned marker = 0; marker != 4; ++marker) fixture.oldLine(std::uint8_t(marker));
    require(fixture.verifies == 0 && fixture.switches == 0, "route used a standby path that does not exist");
    std::puts("uncreatable standby reported, primary path kept");
}

// A standby path that never opens is retired at the age limit while the primary path carries on.
void unansweredStandby() {
    Fixture fixture("route-failure-test-idle");
    fixture.open();
    const auto started = Clock::now();
    fixture.survey({{"serial", 1}, {"phase", "measure"}});
    wait([&] { fixture.pump(); return fixture.offers(0); }, "standby path did not offer a connection");
    const auto offered = Clock::now();
    unsigned marker = 0;
    auto last = Clock::time_point{};
    wait([&] {
        fixture.pump();
        if (Clock::now() - last >= 500ms) {
            fixture.oldLine(std::uint8_t(marker++ & 0xff));
            last = Clock::now();
        }
        return fixture.retired != 0;
    }, "standby path that never opened was not retired", 17s);
    require(fixture.reported(0) && fixture.retired == 1, "retired standby path was not reported once");
    require(Clock::now() - offered >= 14500ms, "standby path was retired before the age limit");
    fixture.oldLine(std::uint8_t(marker & 0xff));
    require(fixture.verifies == 0 && fixture.switches == 0 && fixture.commits == 0, "route used a standby path that never opened");
    // The route keeps surveying after the retirement.
    const auto before = fixture.surveys.size();
    fixture.survey({{"serial", 2}, {"phase", "measure"}});
    wait([&] { fixture.pump(); return fixture.offers(before); }, "route stopped surveying after the retirement");
    require(fixture.retired == 1, "retirement was reported twice");
    std::puts("unopened standby retired, primary path kept");
}

// A switch proposal the other seat never accepts times out and the primary path carries on.
void unansweredSwitch() {
    // The far end answers primary probes late, so the surveyed path measures better.
    Fixture fixture("route-failure-test-switch", 200);
    fixture.open();
    fixture.survey({{"serial", 1}, {"phase", "select"}});
    wait([&] { fixture.pump(); return fixture.offers(0); }, "standby path did not offer a connection");
    fixture.answer();
    wait([&] { fixture.pump(); return fixture.standby->IsOpen(); }, "standby path did not open");
    require(fixture.retired == 0 && fixture.verifies == 0, "standby path was used before it opened");
    wait([&] { fixture.pump(); return fixture.switches != 0; }, "route never proposed the standby path", 8s);
    const auto proposed = Clock::now();
    require(fixture.switches == 1 && fixture.commits == 0, "route committed without the other seat's acceptance");
    unsigned marker = 0;
    auto last = Clock::time_point{};
    wait([&] {
        fixture.pump();
        if (Clock::now() - last >= 250ms) {
            require(fixture.commits == 0 && &fixture.route.Active() == &fixture.primary, "unanswered proposal moved the route");
            fixture.oldLine(std::uint8_t(marker++ & 0xff), 60);
            last = Clock::now();
        }
        return Clock::now() - proposed >= 5500ms;
    }, "proposal window did not pass", 8s);
    require(fixture.verifies == 1 && fixture.switches == 1, "route re-proposed the standby path during the backoff");
    fixture.oldLine(std::uint8_t(marker & 0xff), 60);
    // The proposal is gone: a new survey retires the old standby path and starts another.
    const auto before = fixture.surveys.size();
    fixture.survey({{"serial", 2}, {"phase", "select"}});
    wait([&] { fixture.pump(); return fixture.retired == 1 && fixture.offers(before); }, "route kept the failed standby path");
    require(&fixture.route.Active() == &fixture.primary && fixture.route.ActivePathEpoch() == 0, "route left the primary path");
    std::puts("unanswered switch timed out, primary path kept");
}
}

int main() {
    try {
        uncreatableStandby();
        unansweredSwitch();
        unansweredStandby();
    } catch (const std::exception& error) {
        std::fprintf(stderr, "route failure check failed: %s\n", error.what());
        return 1;
    }
    std::puts("route failure checks passed");
    return 0;
}
