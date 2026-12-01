#pragma once
#include "WebMovement.hpp"
// 只在浏览器宿主接入扩展输入；原核心文本与普通输入路径保持原样。
#define update_replay_gameplay_movement web_update_replay_gameplay_movement
#include "GamePlatformServices.hpp"
#undef update_replay_gameplay_movement
#include "platform/web/DirectInput.hpp"
#include "platform/web/NativeHotRender.hpp"
#include "platform/web/RenderQueue.hpp"
#include <fstream>
#include <map>
#include <memory>

namespace kaikeidou {
namespace multiplayer { struct CooperativeState; }

RenderQueue& shared_render_queue();
DirectMotionState& shared_direct_motion();
extern DirectMotionState* g_active_direct_motion;

class WebHost final : public GamePlatformServices, public ApplicationStartupServices, public MultiplayerReplayUi {
    using Bytes = std::vector<std::uint8_t>;
    std::fstream save_file_;
    std::map<U, std::fstream> files_, config_files_;
    std::map<U, std::string> recording_paths_;
    std::map<U, std::string> config_write_paths_;
    std::string save_write_path_;
    Bytes session_save_bytes_;
    U next_handle_ = 0x70000000, next_allocation_ = 0x2000000;
    bool rendering_snapshot_ = false, suppress_drawing_ = false;
    std::string data_path(std::string_view) const;
    bool try_memory_string(U, std::string&) const;
    std::string memory_string(U) const;
    void draw_scene(U);
    void draw_player_layer(unsigned entry);
    unsigned drawing_seat_ = 0xffffffffu;
    MotionTracker motion_{};
    NativeDisplayCtx native_ctx_{};
public:
    struct Snapshot {
        unsigned frames, next_handle, next_allocation;
        bool exiting, virtual_input, suppress_drawing;
        std::array<std::uint8_t, 256> keys;
    };
    Snapshot snapshot() const {
        if (!files_.empty() || !config_files_.empty() || save_file_.is_open() || !save_write_path_.empty())
            THKKD_THROW((std::logic_error("帧边界存在未关闭的文件")));
        return {frames, next_handle_, next_allocation_, exiting, virtual_input, suppress_drawing_, virtual_keys};
    }
    void restore(const Snapshot& s) {
        frames = s.frames;
        next_handle_ = s.next_handle;
        next_allocation_ = s.next_allocation;
        exiting = s.exiting;
        virtual_input = s.virtual_input;
        suppress_drawing_ = s.suppress_drawing;
        virtual_keys = s.keys;
        motion_.reset();
    }
    RenderQueue& render_queue;
    DirectMotionState& direct_motion;
    unsigned frames = 0;
    bool exiting = false;
    bool no_render = false;
    bool local_results = false;
    std::string replay_override;
    std::vector<MultiplayerReplayRow> multiplayer_replay_rows_;
    bool multiplayer_replay_rows_loaded = false;
    bool virtual_input = false;
    std::array<std::uint8_t, 256> virtual_keys{};
    bool high_refresh = false;
    bool always_hitbox = false;
    const multiplayer::CooperativeState* multiplayer_state = nullptr;
    unsigned local_seat = 0;
    WebHost(GameState& state, bool replay_variant = true);
    using GamePlatformServices::invoke;
    MenuScenePlatformResult invoke(const MenuSceneRequest&, MenuReplayFormatMemory* = nullptr) override;
    ApplicationStartupPlatformResult invoke(const ApplicationStartupRequest&) override;
    MultiplayerReplayUi* multiplayer_replay_ui() override { return this; }
    std::vector<MultiplayerReplayRow> rows() override;
    bool labels(std::string& characters, std::string& difficulty) override;
    bool begin_save(std::uint32_t slot, const std::string& name, std::string& error) override;
    std::uint32_t save_state(std::string& error) override;
    CombinedGameHostPlatform combined_platform() { return {*this, *this, pause_platform(), *this, *this, *this}; }
    bool open(std::string_view, bool) override;
    std::size_t read(std::uint8_t*, std::size_t) override;
    void write(const std::uint8_t*, std::size_t) override;
    void close() override;
    void present_gameplay() override;
    void finish_gameplay() override { suppress_drawing_ = false; }
    void reset_motion_tracking() noexcept { motion_.reset(); }
};
} // namespace kaikeidou
