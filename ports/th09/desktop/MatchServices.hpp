#pragma once

#include <eagler/netplay/NativeRoomTransport.hpp>
#include <eagler/netplay/RoomService.hpp>

namespace th09::desktop {

struct MatchReplayUpload {
    std::string origin, token;
    std::int64_t expiresAt = 0;
    std::vector<std::uint8_t> file;
    // The receipt channel belongs to the original room and outlives its close.
    std::function<void(std::string)> onReceipt;
};

using MatchReplayUploader = void (*)(MatchReplayUpload) noexcept;

void upload_match_replay(MatchReplayUpload upload) noexcept;

struct ReplayReceipts;

class MatchServices final : public Netplay::RoomService {
public:
    explicit MatchServices(MatchReplayUploader uploader = upload_match_replay);
    void Negotiated(const nlohmann::json&) override;
    void Receive(const nlohmann::json&) override;
    void Flush(const Send&) override;
    bool ReportMatch(Netplay::NativeRoomTransport&, std::uint32_t start, std::uint32_t frames,
                     unsigned winner, unsigned first, unsigned second);
    bool MatchReplayEnabled() const { return replayUploadEnabled; }
    void PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file, std::string origin);

private:
    struct ReplayUpload {
        std::uint32_t start = 0;
        std::int64_t expiresAt = 0;
        std::string token, origin;
        bool notify = false;
        std::vector<std::uint8_t> file;
    };
    bool reportMatch = false;
    MatchReplayUploader replayUploader = nullptr;
    bool replayUploadEnabled = false;
    std::optional<ReplayUpload> replayUpload;
    std::optional<std::uint32_t> replayCompleted;
    std::shared_ptr<ReplayReceipts> replayReceipts;
    ReplayUpload *replayFor(std::uint32_t start);
    void uploadReplay();
};

} // namespace th09::desktop
