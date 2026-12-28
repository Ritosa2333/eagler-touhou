#include "MatchServices.hpp"
#include <eagler/netplay/NativeHttp.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <deque>
#include <exception>
#include <mutex>
#include <thread>
#include <utility>

namespace th09::desktop {
namespace {
constexpr std::size_t maxPendingRounds = 16;
constexpr std::size_t maxReplayBytes = 1024 * 1024;

std::int64_t unixMillis() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
}

long postReplay(const MatchReplayUpload& upload, std::string& receipt) {
    Netplay::NativeHttpRequest request;
    request.url = upload.origin;
    request.fixedPath = "/api/v1/th09/replays";
    request.body = {reinterpret_cast<const char*>(upload.file.data()), upload.file.size()};
    request.headers = {"Content-Type: application/octet-stream", "Authorization: Bearer " + upload.token};
    const auto response = Netplay::PostNativeHttp(request);
    if (response.complete && response.status == 200) {
        const auto result = nlohmann::json::parse(response.body, nullptr, false);
        if (result.is_object() && result.contains("receipt") && result["receipt"].is_string())
            receipt = result["receipt"].get<std::string>();
    }
    return response.status;
}

struct UploadQueue {
    std::mutex mutex;
    std::deque<MatchReplayUpload> waiting;
    unsigned workers = 0;
};

void runUploads(std::shared_ptr<UploadQueue> queue)
{
    for (;;) {
        MatchReplayUpload upload;
        {
            std::lock_guard lock(queue->mutex);
            if (queue->waiting.empty()) {
                --queue->workers;
                return;
            }
            upload = std::move(queue->waiting.front());
            queue->waiting.pop_front();
        }
        try {
            for (int delay = 250; unixMillis() < upload.expiresAt; delay = (std::min)(delay * 2, 5000)) {
                std::string receipt;
                const auto status = postReplay(upload, receipt);
                if (upload.onReceipt && !receipt.empty()) upload.onReceipt(std::move(receipt));
                if (status && status < 500 && status != 408 && status != 429) break;
                if (unixMillis() + delay >= upload.expiresAt) break;
                std::this_thread::sleep_for(std::chrono::milliseconds(delay));
            }
        } catch (const std::exception&) { std::fputs("Replay upload interrupted\n", stderr); }
    }
}
}

bool upload_match_replay(MatchReplayUpload &upload) noexcept
{
    try {
        static auto queue = std::make_shared<UploadQueue>();
        std::lock_guard lock(queue->mutex);
        if (queue->waiting.size() >= maxPendingRounds) return false;
        if (queue->workers < 4) {
            std::thread(runUploads, queue).detach();
            ++queue->workers;
        }
        queue->waiting.push_back(std::move(upload));
        return true;
    } catch (const std::exception&) {
        std::fputs("Could not queue replay upload\n", stderr);
        return false;
    }
}

using Json = nlohmann::json;

struct ReplayReceipts {
    std::mutex mutex;
    std::deque<std::string> pending;
};

MatchServices::MatchServices(std::string origin, MatchReplayUploader uploader)
    : replayOrigin(std::move(origin)), replayUploader(uploader), replayReceipts(std::make_shared<ReplayReceipts>()) {}

void MatchServices::Negotiated(const Json &message)
{
    reportMatch = message.value("th09MatchReport", Json(nullptr)) == true;
    replayUploadEnabled = replayUploader && !replayOrigin.empty() &&
                          message.value("th09ReplayUpload", Json(nullptr)) == true;
    if (!replayUploadEnabled) pending.clear();
}

void MatchServices::Receive(const Json &message)
{
    if (!replayUploadEnabled || message.value("type", "") != "th09-replay-upload" ||
        (message.contains("game") && message["game"] != "th09")) return;
    const auto start = message.find("start");
    const auto token = message.find("token");
    const auto expiresAt = message.find("expiresAt");
    if (start == message.end() || !start->is_number_unsigned() ||
        start->get<std::uint64_t>() > UINT32_MAX || token == message.end() || !token->is_string() ||
        expiresAt == message.end() || !expiresAt->is_number_unsigned()) return;
    const auto &value = token->get_ref<const std::string &>();
    const auto now = static_cast<std::uint64_t>(unixMillis());
    const auto deadline = expiresAt->get<std::uint64_t>();
    if (value.empty() || value.size() > 153 || deadline <= now || deadline > now + 180000 ||
        value.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-") != std::string::npos)
        return;
    const auto frame = start->get<std::uint32_t>();
    if (submitted.count(frame)) return;
    auto &upload = pending[frame];
    if (upload.expiresAt >= static_cast<std::int64_t>(deadline)) return;
    upload.token = value;
    upload.expiresAt = static_cast<std::int64_t>(deadline);
    upload.onReceipt = {};
    if (message.value("notify", Json(nullptr)) == true) {
        upload.onReceipt = [channel = std::weak_ptr<ReplayReceipts>(replayReceipts)](std::string receipt) {
            if (receipt.empty() || receipt.size() > 160) return;
            const auto receipts = channel.lock();
            if (!receipts) return;
            std::lock_guard lock(receipts->mutex);
            receipts->pending.push_back(std::move(receipt));
        };
    }
    dispatchReplays();
}

void MatchServices::Flush(const Send &send)
{
    dispatchReplays();
    std::deque<std::string> receipts;
    {
        std::lock_guard lock(replayReceipts->mutex);
        receipts.swap(replayReceipts->pending);
    }
    for (auto &receipt : receipts) {
        if (!send({{"type", "th09-replay-saved"}, {"receipt", receipt}})) {
            std::lock_guard lock(replayReceipts->mutex);
            replayReceipts->pending.push_back(std::move(receipt));
        }
    }
}

void MatchServices::dispatchReplays()
{
    if (pending.empty()) return;
    const auto now = unixMillis();
    std::size_t files = 0, grants = 0, ready = 0;
    for (auto it = pending.begin(); it != pending.end();) {
        auto &[start, job] = *it;
        if (!job.token.empty() && job.expiresAt <= now) {
            job.token.clear();
            job.onReceipt = {};
            if (job.file.empty()) {
                it = pending.erase(it);
                continue;
            }
        }
        if (job.file.empty()) ++grants;
        else if (job.token.empty()) ++files;
        else if (replayUploader(job)) {
            submitted.insert(start);
            it = pending.erase(it);
            continue;
        } else if (++ready > maxPendingRounds) {
            std::fprintf(stderr, "Replay upload backlog full at frame %u\n", unsigned(start));
            it = pending.erase(it);
            continue;
        }
        ++it;
    }
    // Late grants without files must not displace other rounds' recordings.
    for (auto it = pending.begin(); files > maxPendingRounds || grants > maxPendingRounds;) {
        const auto &job = it->second;
        if (files > maxPendingRounds && job.token.empty()) --files;
        else if (grants > maxPendingRounds && job.file.empty()) --grants;
        else {
            ++it;
            continue;
        }
        std::fprintf(stderr, "Unpaired replay limit reached at frame %u\n", unsigned(it->first));
        it = pending.erase(it);
    }
}

bool MatchServices::ReportMatch(Netplay::NativeRoomTransport &room, std::uint32_t start,
                                std::uint32_t frames, unsigned winner, unsigned first, unsigned second)
{
    return reportMatch && room.SendServiceMessage(*this, Json{{"type", "th09-match"}, {"start", start},
        {"frames", frames}, {"winner", winner}, {"characters", Json::array({first, second})}}.dump());
}

void MatchServices::PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file)
{
    if (!MatchReplayEnabled() || file.empty() || file.size() > maxReplayBytes ||
        submitted.count(start)) return;
    auto &upload = pending[start];
    if (!upload.file.empty()) return;
    upload.origin = replayOrigin;
    upload.file = std::move(file);
    dispatchReplays();
}

} // namespace th09::desktop
