#include "MatchServices.hpp"
#include <eagler/netplay/NativeHttp.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <mutex>
#include <thread>
#include <utility>

namespace {
using namespace std::chrono_literals;
using th09::desktop::MatchReplayUpload;
using th09::desktop::MatchServices;
using Json = nlohmann::json;
constexpr auto origin = "https://example.invalid";

void require(bool ok, const char *error)
{
    if (!ok) {
        std::fprintf(stderr, "%s\n", error);
        std::_Exit(EXIT_FAILURE);
    }
}

std::uint64_t now()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
}

void enable(MatchServices &service)
{
    service.Negotiated({{"th09ReplayUpload", true}});
}

void capture(MatchServices &service, unsigned start, char tag)
{
    service.PublishMatchReplay(start, {static_cast<std::uint8_t>(tag)});
}

Json grant(unsigned start, char tag)
{
    return {{"type", "th09-replay-upload"}, {"start", start}, {"game", "th09"},
            {"expiresAt", now() + 60000}, {"token", std::string(1, tag)}, {"notify", true}};
}

std::string accepted;
bool available = true;

bool submit(MatchReplayUpload &job) noexcept
{
    if (!available) return false;
    require(job.file.size() == 1 && job.token == std::string(1, char(job.file.front())),
            "grant does not match the submitted replay");
    accepted += job.token;
    if (job.onReceipt) job.onReceipt(job.token);
    return true;
}

std::string receipts(MatchServices &service, bool canSend = true)
{
    std::string result;
    service.Flush([&](const Json &message) {
        require(message.at("type") == "th09-replay-saved", "unexpected room message");
        result += message.at("receipt").get<std::string>();
        return canSend;
    });
    return result;
}

void matchRounds()
{
    for (auto [order, expected] : {std::pair{"abcABC", "abc"}, {"ABCaacb", "abc"}, {"abcdCADB", "abcd"},
                                  {"aAbBcC", "abc"}, {"AaBbCc", "abc"}, {"aaAabABBb", "ab"}}) {
        MatchServices service(origin, submit);
        enable(service);
        accepted.clear();
        for (char event : std::string(order)) {
            if (event >= 'a') capture(service, 1000u * (event - 'a'), event);
            else service.Receive(grant(1000u * (event - 'A'), char(event - 'A' + 'a')));
        }
        auto sent = receipts(service);
        std::sort(accepted.begin(), accepted.end());
        std::sort(sent.begin(), sent.end());
        require(accepted == expected && sent == expected, order);
    }
}

void resumeAndRestart()
{
    MatchServices old(origin, submit), next(origin, submit);
    enable(old);
    capture(old, 0, 'a');
    enable(old);
    enable(next);
    next.Receive(grant(0, 'b'));
    old.Receive(grant(0, 'a'));
    capture(next, 0, 'b');
    require(receipts(old, false) == "a", "missing original receipt");
    require(receipts(next) == "b", "new run inherited an old receipt");
    require(receipts(old) == "a" && receipts(old).empty(), "unsent receipt must survive until forwarded");
}

std::vector<MatchReplayUpload> held;

bool defer(MatchReplayUpload &job) noexcept
{
    held.push_back(std::move(job));
    return true;
}

void lateReceiptAfterExit()
{
    auto current = std::make_shared<MatchServices>("https://previous.invalid", defer);
    enable(*current);
    capture(*current, 0, 'a');
    current->Receive(grant(0, 'a'));
    capture(*current, 10, 'x');
    current->Receive(grant(20, 'y'));
    std::weak_ptr<MatchServices> previous = current;
    current.reset();
    require(previous.expired(), "upload retained a closed room");
    require(held.size() == 1 && held[0].token == "a" && held[0].file == std::vector<std::uint8_t>{'a'},
            "closing the room lost the previous upload");

    current = std::make_shared<MatchServices>(origin, defer);
    enable(*current);
    current->Receive(grant(10, 'b'));
    capture(*current, 20, 'c');
    require(held.size() == 1, "new run paired a file or grant from the old run");
    current->Receive(grant(0, 'd'));
    capture(*current, 0, 'd');
    require(held.size() == 2 && held[1].token == "d" && held[1].file == std::vector<std::uint8_t>{'d'},
            "new run could not reuse a round start");
    require(held[0].origin == "https://previous.invalid" && held[1].origin == origin, "replay site crossed runs");
    held[0].onReceipt("old");
    require(receipts(*current).empty(), "late receipt crossed runs");
    held[1].onReceipt("current");
    enable(*current);
    require(receipts(*current, false) == "current", "missing receipt after reconnect");
    require(receipts(*current) == "current" && receipts(*current).empty(), "receipt lost or sent twice");
    held.clear();
}

void refusedAndExpired()
{
    MatchServices service(origin, submit);
    enable(service);
    accepted.clear();
    capture(service, 200, 'a');
    auto expired = grant(200, 'x');
    expired["expiresAt"] = now() - 1;
    service.Receive(expired);
    auto wrong = grant(200, 'x');
    wrong["game"] = "th03";
    service.Receive(wrong);
    for (unsigned i = 0; i < 17; ++i) service.Receive(grant(i, 'x'));
    MatchServices offline("", submit);
    enable(offline);
    capture(offline, 1, 'a');
    offline.Receive(grant(1, 'a'));
    require(!offline.MatchReplayEnabled() && receipts(offline).empty() && accepted.empty(),
            "a grant cannot choose a destination when there is no configured site");
    available = false;
    service.Receive(grant(200, 'a'));
    require(receipts(service).empty() && accepted.empty(), "refusal is not delivery");
    available = true;
    require(receipts(service) == "a" && accepted == "a", "retry must retain both halves");
}

void delayedReceipts()
{
    MatchServices service(origin, submit);
    enable(service);
    accepted.clear();
    const std::string rounds = "abcdefghijklmnopqrstu";
    for (unsigned i = 0; i < rounds.size(); ++i) {
        capture(service, i, rounds[i]);
        service.Receive(grant(i, rounds[i]));
    }
    require(receipts(service, false) == rounds && receipts(service) == rounds, "dropped receipt");
    require(receipts(service).empty() && accepted == rounds, "notification retry resent a recording");
}

std::mutex mutex;
std::condition_variable changed;
bool blocked = true;
std::string posted;

void busy()
{
    MatchServices service(origin);
    enable(service);
    for (unsigned i = 0; i < 4; ++i) {
        capture(service, i, char('a' + i));
        service.Receive(grant(i, char('a' + i)));
    }
    {
        std::unique_lock lock(mutex);
        require(changed.wait_for(lock, 3s, [] { return posted.size() == 4; }), "four active uploads expected");
    }
    {
        MatchServices previous(origin);
        enable(previous);
        capture(previous, 4, 'x');
        previous.Receive(grant(4, 'x'));
    }
    capture(service, 4, 'e');
    service.Receive(grant(4, 'e'));
    capture(service, 5, 'f');
    auto shortGrant = grant(5, 'f');
    const auto expires = now() + 100;
    shortGrant["expiresAt"] = expires;
    service.Receive(shortGrant);
    MatchServices late(origin, submit);
    enable(late);
    late.Receive(shortGrant);
    std::this_thread::sleep_until(std::chrono::system_clock::time_point(std::chrono::milliseconds(expires)));
    {
        std::lock_guard lock(mutex);
        require(posted.size() == 4, "too many concurrent uploads");
        blocked = false;
        changed.notify_all();
    }
    capture(late, 5, 'g');
    late.Receive(grant(5, 'g'));
    require(receipts(late) == "g", "expired grant consumed a late file");
    std::string result;
    const auto deadline = std::chrono::steady_clock::now() + 3s;
    while (result.size() < 5 && std::chrono::steady_clock::now() < deadline) {
        result += receipts(service);
        std::this_thread::sleep_for(1ms);
    }
    std::sort(result.begin(), result.end());
    std::unique_lock lock(mutex);
    require(changed.wait_until(lock, deadline, [] { return posted.size() >= 6; }), "accepted jobs lost on close");
    std::sort(posted.begin(), posted.end());
    require(posted == "abcdex" && result == "abcde", "queued replay missing, stale receipt or expired grant used");
}
}

namespace Netplay {
NativeHttpResponse PostNativeHttp(const NativeHttpRequest &request)
{
    std::unique_lock lock(mutex);
    const auto credential = "Authorization: Bearer " + std::string(request.body);
    require(request.body.size() == 1 &&
            std::find(request.headers.begin(), request.headers.end(), credential) != request.headers.end(),
            "upload credential does not match the recorded bytes");
    posted += request.body;
    changed.notify_all();
    changed.wait(lock, [] { return !blocked; });
    return {200, true, nlohmann::json{{"receipt", request.body}}.dump()};
}

bool NativeRoomTransport::SendServiceMessage(const RoomService &, const std::string &)
{
    std::_Exit(EXIT_FAILURE);
}
}

int main()
{
    matchRounds();
    resumeAndRestart();
    lateReceiptAfterExit();
    refusedAndExpired();
    delayedReceipts();
    busy();
}
