#include "Host.hpp"
#include <eagler/netplay/NativeHttp.hpp>
#include <eagler/netplay/NativeRoomTransport.hpp>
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

long postReplay(const Netplay::MatchReplayUpload& upload, std::string& receipt) {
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

void upload_match_replay(Netplay::MatchReplayUpload upload) noexcept {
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
            } catch (const std::exception&) {}
            active.fetch_sub(1, std::memory_order_relaxed);
        }).detach();
    } catch (const std::exception&) {
        active.fetch_sub(1, std::memory_order_relaxed);
    }
}
}
