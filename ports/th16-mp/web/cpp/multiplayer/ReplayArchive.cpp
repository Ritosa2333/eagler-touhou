#include "ReplayArchive.hpp"
#include <eagler/netplay/SpectatorStageScalars.hpp>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <fstream>

namespace th16 {
namespace {
constexpr u32 kFormat = 1, kChallenge = 2, kKeepBullets = 3, kPrivateSeasonItems = 4;

template<class Codec>
bool fields(Codec& codec, ReplayArchive::Metadata& meta) {
    auto& start = meta.start;
    auto& summary = meta.summary;
    if (!codec.Array(meta.build) || !codec.Values(start.seed, start.difficulty, meta.score, summary.timestamp) ||
        !codec.Array(summary.name)) return false;
    for (int seat = 0; seat < start.count; ++seat)
        if (!codec.Values(start.shot[seat], start.season[seat])) return false;
    return true;
}

bool parse(const Netplay::InputReplayInfo& info, ReplayArchive::Metadata& meta) {
    const auto& config = info.config;
    const u32 mode = config.gameplayAbi & ~kPrivateSeasonItems;
    if (config.gameId != 16 || mode < kFormat || mode > kKeepBullets || config.playerCount < 2 ||
        config.playerCount > GameGlobals::kMaxPlayers || config.recordedPlayer >= config.playerCount ||
        !info.chapterCount) return false;
    meta.start.count = config.playerCount;
    meta.start.challenge = mode != kFormat;
    meta.start.keep_bullets_on_miss = mode == kKeepBullets;
    meta.start.private_season_items = config.gameplayAbi & kPrivateSeasonItems;
    Netplay::SpectatorScalars::Reader reader(config.description);
    if (!fields(reader, meta) || !reader.Done() || !meta.start.valid() || meta.summary.name[8]) return false;
    const bool extra = meta.start.difficulty == 4;
    if (info.chapterCount > (extra ? 1u : 6u)) return false;
    for (u32 i = 0; i < info.chapterCount; ++i)
        if (info.chapters[i].label != (extra ? 7u : 1u + i)) return false;
    meta.summary.shot = meta.start.shot[config.recordedPlayer];
    meta.summary.season = extra ? 4 : meta.start.season[config.recordedPlayer];
    meta.summary.difficulty = meta.start.difficulty;
    meta.summary.stage = i32(info.chapters[info.chapterCount - 1].label);
    return true;
}
}

bool ReplayArchive::inspect(const u8* data, size_t size, Metadata& meta, Netplay::InputReplayInfo& info) {
    return Netplay::InputReplay::Inspect(data, size, &info) && parse(info, meta);
}

bool ReplayArchive::load(const u8* data, size_t size, const Build& build) {
    Netplay::InputReplay decoded;
    Metadata meta;
    if (!decoded.Decode(data, size) || !parse(decoded.Info(), meta) || meta.build != build) return false;
    inputs_ = std::move(decoded);
    meta_ = meta;
    return true;
}

bool ReplayArchive::begin(GameSession& game, const GameSession::CoopStart& start, unsigned local, const Build& build) {
    if (!start.valid() || local >= unsigned(start.count)) return false;
    const u32 mode = start.keep_bullets_on_miss ? kKeepBullets : start.challenge ? kChallenge : kFormat;
    const u32 format = mode | (start.private_season_items ? kPrivateSeasonItems : 0);
    if (!inputs_.Begin({16, format, u8(start.count), u8(local), {}})) return false;
    game_ = &game;
    meta_.start = start;
    meta_.build = build;
    meta_.summary.shot = start.shot[local];
    meta_.summary.season = start.difficulty == 4 ? 4 : start.season[local];
    meta_.summary.difficulty = start.difficulty;
    game.coop_replays = this;
    return true;
}

bool ReplayArchive::append(u32 frame, u32 stage, const Netplay::InputReplay::Frame& inputs) {
    return stage >= 1 && stage <= 7 && inputs_.Append(frame, stage, inputs.data(), meta_.start.count);
}

ReplayArchive::Result ReplayArchive::result() const {
    // 中途暂停再继续必须重演菜单帧，但存盘时不把末尾的选槽和名字输入录进去。
    return {u32(game_->globals.score), game_->game_live && !(game_->game.flags & GameManager::kMenuOpen) &&
        game_->globals.scene_request != i32(SceneId::Title) && game_->globals.scene_request != i32(SceneId::Exit)};
}

void ReplayArchive::mark_playable(Result result) {
    if (result.playable) {
        playable_ = info().frameCount;
        meta_.score = result.score;
    }
}

std::string ReplayArchive::path(int slot) const {
    char file[32];
    std::snprintf(file, sizeof file, "/replay/th16mp_%02d.rpy", slot);
    return game_->replay_directory() + file;
}

bool ReplayArchive::slot_exists(int slot) {
    if (!game_ || slot < 1 || slot > GameMenu::kReplaySlots) return false;
    auto& summary = summaries_[slot - 1];
    if (summary.stage) return true;
    std::ifstream file(path(slot), std::ios::binary | std::ios::ate);
    if (!file || file.tellg() <= 0 || file.tellg() > std::streamoff(Netplay::InputReplay::MaxBytes)) return false;
    std::vector<u8> bytes(size_t(file.tellg()));
    Metadata meta;
    Netplay::InputReplayInfo details;
    if (!file.seekg(0).read(reinterpret_cast<char*>(bytes.data()), bytes.size()) ||
        !inspect(bytes.data(), bytes.size(), meta, details)) return false;
    summary = meta.summary;
    return true;
}

bool ReplayArchive::slot_summary(int slot, ReplaySummary& out) {
    if (!slot_exists(slot)) return false;
    out = summaries_[slot - 1];
    return true;
}

ReplaySummary ReplayArchive::prepare_save(i32 stage) {
    meta_.summary.stage = stage;
    meta_.summary.timestamp = i32(std::time(nullptr));
    return meta_.summary;
}

bool ReplayArchive::write(int slot, const char* name) {
    if (!game_ || !playable_ || !name || std::strlen(name) > 8 || game_->replay_directory().empty()) return false;
    prepare_save(i32(info().chapters[info().chapterCount - 1].label));
    std::snprintf(meta_.summary.name, sizeof meta_.summary.name, "%-8s", name);
    Netplay::SpectatorScalars::Writer writer;
    std::vector<u8> bytes;
    if (!fields(writer, meta_) || !inputs_.Encode(&bytes, &writer.Bytes(), playable_)) return false;
    const auto target = path(slot), temporary = target + ".tmp";
    std::ofstream file(temporary, std::ios::binary);
    file.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    file.close();
    if (!file || std::rename(temporary.c_str(), target.c_str())) {
        std::remove(temporary.c_str());
        return false;
    }
    if (slot <= GameMenu::kReplaySlots) summaries_[slot - 1] = meta_.summary;
    saved_ = playable_;
    if (game_->on_saved) game_->on_saved();
    return true;
}

bool ReplayArchive::save(int slot, const char* name) {
    if (!game_ || slot < 1 || slot > GameMenu::kReplaySlots) return false;
    // 菜单输入会同步，手动覆盖槽位只允许本机确认。
    if (game_->menu.state == GameMenu::ReplayName &&
        !(game_->coop_input[info().config.recordedPlayer].held & game_->supervisor.input.pressed & InputState::kConfirmMask)) return true;
    if (!write(slot, name)) return false;
    if (slot == automatic_slot_) automatic_slot_ = 0;
    return true;
}

bool ReplayArchive::autosave() {
    if (!game_ || playable_ == saved_) return true;
    if (!automatic_slot_) {
        for (int slot = 1; slot <= 99; ++slot) {
            if (!std::ifstream(path(slot), std::ios::binary)) {
                automatic_slot_ = slot;
                break;
            }
        }
    }
    return automatic_slot_ && write(automatic_slot_, "AUTO");
}

}
