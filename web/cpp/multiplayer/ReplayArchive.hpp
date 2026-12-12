#pragma once
#include "game/GameSession.hpp"
#include <eagler/netplay/InputReplay.hpp>
#include <array>

namespace th16 {

// 只记录已确认的输入。重放和联机共用 GameSession 的开局、输入解码与逐帧逻辑。
class ReplayArchive final : public ReplayStore {
public:
    using Build = std::array<u32, 4>;
    struct Metadata {
        GameSession::CoopStart start;
        Build build{};
        ReplaySummary summary;
        u32 score = 0;
    };
    static bool inspect(const u8* data, size_t size, Metadata& meta, Netplay::InputReplayInfo& info);
    bool begin(GameSession& game, const GameSession::CoopStart& start, unsigned local, const Build& build);
    bool append(u32 frame, u32 stage, const Netplay::InputReplay::Frame& inputs);
    struct Result { u32 score; bool playable; };
    Result result() const;
    void mark_playable(Result result);
    bool autosave();
    bool load(const u8* data, size_t size, const Build& build);
    const Metadata& metadata() const { return meta_; }
    const Netplay::InputReplayInfo& info() const { return inputs_.Info(); }
    const Netplay::InputReplay::Frame* frame(u32 index) const { return inputs_.FrameAt(index); }
    bool slot_exists(int slot) override;
    ReplaySummary prepare_save(i32 stage) override;
    bool save(int slot, const char* name) override;
    bool slot_summary(int slot, ReplaySummary& out) override;

private:
    GameSession* game_ = nullptr;
    Netplay::InputReplay inputs_;
    Metadata meta_;
    std::array<ReplaySummary, GameMenu::kReplaySlots> summaries_{};
    u32 playable_ = 0;
    u32 saved_ = 0;
    int automatic_slot_ = 0;
    std::string path(int slot) const;
    bool write(int slot, const char* name);
};

}
