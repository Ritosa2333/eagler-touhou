#pragma once

#include <eagler/netplay/SpectatorStageProtocol.hpp>
#include <cstddef>
#include <vector>

namespace Netplay {

// Receive state is independent of playback. The title restores a decoded
// initializer and re-feeds these exact inputs; it never samples a device.
class SpectatorStageHistory {
public:
    static constexpr std::size_t MaxFrames = 108000, MaxBytes = 16 * 1024 * 1024;
    // A full-run title may use the existing byte budget instead of the
    // default stage-length cap. Three-seat packets are the largest inputs.
    static constexpr std::size_t FullRunMaxFrames = MaxBytes / (24 + 12 * 3);
    explicit SpectatorStageHistory(std::size_t frame_limit = MaxFrames)
        : frame_limit_(frame_limit) {}
    struct Segment {
        SpectatorStageEvent checkpoint;
        std::vector<SpectatorFramePacket> inputs;
        std::vector<SpectatorStageEvent> nodes;
        bool ended = false;
    };
    bool Accept(const SpectatorStageEvent& event) {
        if (!SpectatorStageWire::Valid(event) || event.kind == SpectatorEventKind::Bootstrap) return false;
        if (segments_.empty()) {
            if (event.kind != SpectatorEventKind::Checkpoint) return false;
        } else {
            const auto& previous = segments_.back();
            const auto& identity = previous.checkpoint;
            if (ended_ || event.game != identity.game || event.sessionId != identity.sessionId ||
                event.gameplayAbi != identity.gameplayAbi || event.playerCount != identity.playerCount ||
                event.serial <= serial_ || event.frame != next_) return false;
            if (event.kind != SpectatorEventKind::Checkpoint && event.stage != identity.stage) return false;
            if (event.kind == SpectatorEventKind::Checkpoint && event.frame <= identity.frame) return false;
            if(waiting_ && event.kind!=SpectatorEventKind::Checkpoint && event.kind!=SpectatorEventKind::End)return false;
        }
        const auto size = SpectatorStageHeaderBytes + (event.kind == SpectatorEventKind::Checkpoint || event.kind == SpectatorEventKind::Node ? 8 : 0) + event.state.size();
        if (size > MaxBytes - bytes_) return false;
        if (event.kind == SpectatorEventKind::Checkpoint) {
            waiting_ = false;
            Segment segment; segment.checkpoint = event;
            segments_.push_back(std::move(segment)); next_ = event.frame;
        } else if (event.kind == SpectatorEventKind::Node) {
            if (event.checkpoint != segments_.back().checkpoint.serial) return false;
            segments_.back().nodes.push_back(event);
        } else if(event.kind == SpectatorEventKind::SegmentEnd) {
            segments_.back().ended = waiting_ = true;
        } else {
            segments_.back().ended = ended_ = true;
        }
        serial_ = event.serial; bytes_ += size;
        return true;
    }
    bool Accept(const SpectatorFramePacket& input) {
        if (segments_.empty() || ended_ || waiting_ || input.frame != next_ || input.frame == INVALID_FRAME ||
            frames_ >= frame_limit_ || std::size_t(24 + 12 * input.playerCount) > MaxBytes - bytes_) return false;
        const auto& checkpoint = segments_.back().checkpoint;
        if (input.sessionId != checkpoint.sessionId || input.gameplayAbi != checkpoint.gameplayAbi ||
            input.playerCount != checkpoint.playerCount) return false;
        for (unsigned i = 0; i < input.playerCount; ++i) if (!IsValidFrameInput(input.inputs[i])) return false;
        segments_.back().inputs.push_back(input);
        ++next_; ++frames_; bytes_ += 24 + 12 * input.playerCount;
        return true;
    }
    const Segment* Locate(std::uint32_t frame) const {
        for (auto it = segments_.rbegin(); it != segments_.rend(); ++it)
            if (frame >= it->checkpoint.frame && frame - it->checkpoint.frame <= it->inputs.size()) return &*it;
        return nullptr;
    }
    // Versus adapters release completed matches after installing the next one.
    // Paused viewers keep their current prefix until playback crosses that edge.
    void DiscardBefore(std::uint32_t checkpointSerial) {
        if(std::none_of(segments_.begin(),segments_.end(),[&](const auto& segment){return segment.checkpoint.serial==checkpointSerial;}))return;
        std::size_t count=0;
        for(const auto& segment:segments_){
            if(segment.checkpoint.serial>=checkpointSerial)break;
            bytes_-=40+segment.checkpoint.state.size()+segment.inputs.size()*(24+12*segment.checkpoint.playerCount)+segment.nodes.size()*40+(segment.ended?32:0);
            frames_-=segment.inputs.size();++count;
        }
        segments_.erase(segments_.begin(),segments_.begin()+count);
    }
    const std::vector<Segment>& Segments() const { return segments_; }
    std::uint32_t Received() const { return next_; }
    std::uint32_t Serial() const { return serial_; }
    std::size_t Bytes() const { return bytes_; }
    std::size_t FrameLimit() const { return frame_limit_; }
    bool Ended() const { return ended_; }
    bool Waiting() const { return waiting_; }
    bool BootstrapMatches(const SpectatorStageEvent& event) const {
        if (segments_.empty() || event.kind != SpectatorEventKind::Bootstrap) return false;
        const auto& checkpoint = segments_.back().checkpoint;
        return SpectatorStageWire::Valid(event) && event.game == checkpoint.game &&
            event.playerCount == checkpoint.playerCount && event.sessionId == checkpoint.sessionId &&
            event.gameplayAbi == checkpoint.gameplayAbi && event.frame == next_ &&
            event.stage == checkpoint.stage && event.serial == serial_;
    }
    void Clear() { segments_.clear(); next_ = serial_ = 0; bytes_ = frames_ = 0; ended_ = waiting_ = false; }
private:
    std::size_t frame_limit_;
    std::vector<Segment> segments_;
    std::uint32_t next_ = 0, serial_ = 0;
    std::size_t bytes_ = 0, frames_ = 0;
    bool ended_ = false, waiting_ = false;
};
}
