#include "MatchServices.hpp"
#include <eagler/netplay/NativeHttp.hpp>
#include <deque>
#include <mutex>
#include <cstdio>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <exception>
#include <thread>
#include <utility>

namespace th09::desktop {
namespace {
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
}

void upload_match_replay(MatchReplayUpload upload) noexcept {
    static std::atomic<unsigned> active{0};
    if (active.fetch_add(1, std::memory_order_relaxed) >= 4) {
        active.fetch_sub(1, std::memory_order_relaxed);
        return;
    }
    try {
        // The job owns its bytes and receipt channel after the room closes.
        std::thread([upload = std::move(upload)]() mutable {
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
            active.fetch_sub(1, std::memory_order_relaxed);
        }).detach();
    } catch (const std::exception&) {
        std::fputs("Could not start replay upload\n", stderr);
        active.fetch_sub(1, std::memory_order_relaxed);
    }
}

using Json = nlohmann::json;

struct ReplayReceipts {
    std::mutex mutex;
    std::deque<std::string> pending;
};

MatchServices::MatchServices(MatchReplayUploader uploader)
    : replayUploader(uploader), replayReceipts(std::make_shared<ReplayReceipts>()) {}

void MatchServices::Negotiated(const Json &message)
{
    reportMatch = message.value("th09MatchReport", Json(nullptr)) == true;
    replayUploadEnabled = replayUploader && message.value("th09ReplayUpload", Json(nullptr)) == true;
    if (!replayUploadEnabled) replayUpload.reset();
}

void MatchServices::Receive(const Json &message)
{
    if (!replayUploadEnabled || message.value("type", "") != "th09-replay-upload") return;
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
    if (auto *upload = replayFor(start->get<std::uint32_t>())) {
        upload->token = value;
        upload->expiresAt = static_cast<std::int64_t>(deadline);
        upload->notify = message.value("notify", Json(nullptr)) == true;
        uploadReplay();
    }
}

void MatchServices::Flush(const Send &send)
{
    std::deque<std::string> pending;
    {
        std::lock_guard<std::mutex> lock(replayReceipts->mutex);
        pending.swap(replayReceipts->pending);
    }
    for (const auto &receipt : pending) {
        if (!send({{"type", "th09-replay-saved"}, {"receipt", receipt}})) {
            std::lock_guard<std::mutex> lock(replayReceipts->mutex);
            if (replayReceipts->pending.size() < 16) replayReceipts->pending.push_back(receipt);
        }
    }
}

MatchServices::ReplayUpload *MatchServices::replayFor(std::uint32_t start)
{
    if ((replayCompleted && start <= *replayCompleted) ||
        (replayUpload && start < replayUpload->start)) return nullptr;
    if (!replayUpload || start != replayUpload->start) {
        replayUpload = ReplayUpload{};
        replayUpload->start = start;
    }
    return &*replayUpload;
}

void MatchServices::uploadReplay()
{
    if (!replayUploader || !replayUpload || replayUpload->token.empty() || replayUpload->file.empty()) return;
    auto upload = std::move(*replayUpload);
    replayCompleted = upload.start;
    replayUpload.reset();
    try {
        MatchReplayUpload job{std::move(upload.origin), std::move(upload.token), upload.expiresAt, std::move(upload.file), {}};
        if (upload.notify) {
            job.onReceipt = [receipts = replayReceipts](std::string receipt) {
                if (receipt.empty() || receipt.size() > 160) return;
                std::lock_guard<std::mutex> lock(receipts->mutex);
                if (receipts->pending.size() < 16) receipts->pending.push_back(std::move(receipt));
            };
        }
        replayUploader(std::move(job));
    } catch (const std::exception &) { std::fputs("Could not queue replay upload\n", stderr); }
}

bool MatchServices::ReportMatch(Netplay::NativeRoomTransport &room, std::uint32_t start,
                                std::uint32_t frames, unsigned winner, unsigned first, unsigned second)
{
    return reportMatch && room.SendServiceMessage(*this, Json{{"type", "th09-match"}, {"start", start},
        {"frames", frames}, {"winner", winner}, {"characters", Json::array({first, second})}}.dump());
}

void MatchServices::PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file, std::string origin)
{
    if (!MatchReplayEnabled() || origin.empty() || file.empty() || file.size() > 1024 * 1024) return;
    auto *upload = replayFor(start);
    if (!upload || !upload->file.empty()) return;
    upload->origin = std::move(origin);
    upload->file = std::move(file);
    uploadReplay();
}

} // namespace th09::desktop
