#pragma once

#include <eagler/netplay/NativeRoomTransport.hpp>
#include <eagler/netplay/RoomService.hpp>
#include <map>
#include <memory>
#include <set>

namespace th09::desktop {

struct MatchReplayUpload {
    std::string origin, token;
    std::int64_t expiresAt = 0;
    std::vector<std::uint8_t> file;
    std::function<void(std::string)> onReceipt;
};

// A refused job stays with the caller, including its original bytes and grant.
using MatchReplayUploader = bool (*)(MatchReplayUpload &) noexcept;

bool upload_match_replay(MatchReplayUpload &upload) noexcept;

struct ReplayReceipts;

class MatchServices final : public Netplay::RoomService {
public:
    explicit MatchServices(std::string replayOrigin, MatchReplayUploader uploader = upload_match_replay);
    void Negotiated(const nlohmann::json&) override;
    void Receive(const nlohmann::json&) override;
    void Flush(const Send&) override;
    bool ReportMatch(Netplay::NativeRoomTransport&, std::uint32_t start, std::uint32_t frames,
                     unsigned winner, unsigned first, unsigned second);
    bool MatchReplayEnabled() const { return replayUploadEnabled; }
    void PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file);

private:
    bool reportMatch = false;
    const std::string replayOrigin;
    MatchReplayUploader replayUploader = nullptr;
    bool replayUploadEnabled = false;
    std::map<std::uint32_t, MatchReplayUpload> pending;
    std::set<std::uint32_t> submitted;
    std::shared_ptr<ReplayReceipts> replayReceipts;
    void dispatchReplays();
};

} // namespace th09::desktop
