// th16 无头 harness：不依赖 SDL/GL，驱动 game/ 内核做确定性检查。
// 同一源码编译为 WASI（portable/build-harness.mjs）或本机可执行（tests/run.sh）。
//
//   harness rng <seed> <steps>                 → 每行 "step32 seed calls"（与 golden/rng.json 对照）
//   harness rng-float <seed> <steps>           → 每行 "unit signed angle"（IEEE 位型，十进制无符号）
//   harness archive-list <th16.dat>            → 每行 "name size fnv1a64"（与 thtk 解包对照）
//   harness archive-extract <th16.dat> <name> <out>
//   harness anm <th16.dat> <name.anm>          → 逐 entry 报告：name w h format sprites scripts texture
//   harness anm-script <th16.dat> <x.anm> <script>  → 反汇编单个 ANM 脚本（调试）
//   harness anm-run <th16.dat> <name.anm> <scripts: all|3|0-20,40> <frames> [layer]
//                                              → JSON：每帧世界链表各 VM 的 {id, script, bytes(0..0x568 hex)} 与 36 条 layer 绘制链
//                                                （与 tools/oracle/anm-oracle.py 直接执行原版得到的快照逐字节对照）
//   harness anm-bench <th16.dat> <name.anm> <script> <frames> [layer]
//                                              → "frames vms fnv1a64"：只推进不输出快照（性能口径）
//   harness anm-draw <th16.dat> <name.anm> <script> <frames> [layer]
//                                              → 每行一层绘制结果："frame layer script id blend x0 y0 x1 y1 x2 y2 x3 y3 u0 v0 u1 v1 u2 v2 u3 v3 color"
//                                                （spawn 后 tick frames 次再 emit；对应上屏几何，texture 句柄以 entry_index+1 占位）
//   harness scene-boot <th16.dat> <frames> [skip] [f:bits,...]
//                                              → GameSession（与浏览器同一逻辑层）：Boot→Title→主菜单→难度/机体/季节/关卡；frames 帧后报告
//                                                scene/boot_frames/title_live/screen/sub/cursor/difficulty/shot/season/stage/mode/quit/链数/quads，
//                                                随后 "event sfx|screen|scene|bgm-fade|transition|stub N" 与各四边形。skip = DAT_004c1800&0x180；
//                                                f:bits 在第 f 帧注入 held 位（0x1 Z，0x2 X，0x10 ↑，0x20 ↓，0x100 Esc，0x80000 Enter）；
//                                                Pf:button 第 f 帧手柄按钮按下；config=<th16.cfg> 开机读/回写配置（0x43c050）
//   harness pad-input-bits                      → 0x4018e0 手柄按钮表 → 输入位
//   harness config-file <th16.cfg>              → 0x43c050 读 + 校验 + 回写；打印字段与 100 字节映像
//   harness chain-demo                          → ChainManager 走法自检
//   harness frame-clock|room-clock [--sampling] <t0> ... → 逻辑步数或联机采样时机
//   harness input-edges <held0> <held1> ...     → 0x405580 边沿/连发/释放位
//   harness std <th16.dat> <stNN.std>          → STD 头 / 对象 / 四边形 / 实例 / 脚本（0x40ac30）
//   harness stage-run <th16.dat> <stage> <frames>    → StageManager 单独驱动（0x409db0→0x40add0→每帧 0x409e50），逐帧 JSON
//   harness stage-digest <th16.dat> <stage> <frames> → 同一状态流的 FNV-1a 64（tests/golden/stage.json，tools/oracle/stage-oracle.py 同口径）
//   harness game-run <th16.dat> <stage> <shot> <season> <frames> <input "f:held,..."> [enemies "f:n,..."] [dialogue "f:v,..."] [difficulty] [replay_slot] [lives] [refill] [mode]
//                                              → 直接进入场景 7（GameSession::start_game_direct），逐帧 JSON：Player 规范字段（含射击计时、冷却表、
//                                                自机弹 ×live、伤害源 ×live、本帧 sfx）+ 自机 VM 0x568 字节
//                                                （与 tools/oracle/game-oracle.py 快照同结构；enemies/dialogue 为未移植管理器的 PlayerWorld 桩输入）
//                                                环境变量 TH16_FRAMES_FROM=<n>：只输出第 n 帧（1 起）起的快照（长程跑只看换关附近，避免 GB 级 JSON）
//                                                TH16_FRAMES_EVERY=<n>：只输出帧号为 n 的倍数的快照（不影响模拟或摘要）
//   harness game-digest <...同上...>              → 同一状态流的 FNV-1a 64（tests/golden/player.json，game-oracle.py --digest 同口径）
//   harness screen-fade <kind> <duration> <color> <frames> [hold_or_flag]
//                                              → 每行 "frame alpha alive"（kind 4/6/7/9 步进；与 tools/oracle 对拍）
//   harness replay-ff <mode> <counter> <held> [gm=1] [loading=0]
//                                              → 打印 0x448e40 返回码（1 Continue / 6 Restart）
//   harness replay-fps-color <byte>            → 打印 0x4482f0 颜色（十进制）
//   harness ending-smoke <th16.dat> <frames> [extra=0] [shot=0] [continues=0] [draw=<path>] [draw-from=N] [f:bits,...]
//                                              extra=1 diff=4 clear-at=N starts Extra and awards the clear at step N.
//                                              → 启动后强制进结局（0xf）或 Extra 回标题（0x10）；报告 ending_live/index/finished/scene
#include "../../web/cpp/game/Archive.hpp"
#include "../../web/cpp/game/AnmManager.hpp"
#include "../../web/cpp/game/AnmGeometry.hpp"
#include "../../web/cpp/game/AnmRenderer.hpp"
#include "../../web/cpp/game/AnmResource.hpp"
#include "../../web/cpp/game/Bomb.hpp"
#include "../../web/cpp/game/Chain.hpp"
#include "../../web/cpp/game/FrameClock.hpp"
#include "../../web/cpp/game/GameSession.hpp"
#include "../../web/cpp/multiplayer/FrameState.hpp"
#include "../../web/cpp/multiplayer/ReplayArchive.hpp"
#include "../../web/cpp/multiplayer/Room.hpp"
#include "../../web/cpp/game/Input.hpp"
#include "../../web/cpp/game/Laser.hpp"
#include "../../web/cpp/game/Replay.hpp"
#include "../../web/cpp/game/ReplayFile.hpp"
#include "../../web/cpp/game/ReplayRecording.hpp"
#include "../../web/cpp/game/ReplayGlobals.hpp"
#include "../../web/cpp/game/GameGlobals.hpp"
#include "../../web/cpp/game/GameMenu.hpp"
#include "../../web/cpp/game/FrameTimer.hpp"
#include "../../web/cpp/game/GameConfig.hpp"
#include "../../web/cpp/game/Spellcard.hpp"
#include "../../web/cpp/game/SpellPracticeTable.hpp"
#include "../../web/cpp/game/ScoreFile.hpp"
#include "../../web/cpp/game/Rng.hpp"
#include "../../web/cpp/game/ScreenEffect.hpp"
#include "../../web/cpp/game/Music.hpp"
#include "../../web/cpp/game/Sound.hpp"
#include "../../web/cpp/game/Stage.hpp"
#include "../../web/cpp/game/TextPaint.hpp"
#include "../../web/cpp/game/TextRaster.hpp"
#include "../../web/cpp/game/StageTable.hpp"
#include "../../web/cpp/game/Std.hpp"
#include "../../web/cpp/game/Supervisor.hpp"
#include "RecordingDevice.hpp"
#include "DrawDigest.hpp"

#include <algorithm>
#include <charconv>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

using namespace th16;

namespace {

bool read_file(const char* path, std::vector<u8>& out) {
    FILE* f = std::fopen(path, "rb");
    if (!f) return false;
    std::fseek(f, 0, SEEK_END);
    const long size = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    out.resize(size_t(size));
    const size_t got = std::fread(out.data(), 1, out.size(), f);
    std::fclose(f);
    return got == out.size();
}

u64 fnv1a64(const u8* p, size_t n) {
    u64 h = 0xcbf29ce484222325ull;
    for (size_t i = 0; i < n; ++i) { h ^= p[i]; h *= 0x100000001b3ull; }
    return h;
}

u32 bits(float f) { u32 u; std::memcpy(&u, &f, 4); return u; }

int fail(const char* message) { std::fprintf(stderr, "harness: %s\n", message); return 1; }

struct BgmPlaybackTrace final : MusicOutput {
    explicit BgmPlaybackTrace(const GameGlobals& globals) : globals(globals) {}

    const GameGlobals& globals;
    int frame = 0;
    std::string track;

    void open(const BgmEntry& entry) override { track = entry.name; }
    void start() override { std::printf("bgm-start %d %d %s\n", frame, globals.stage, track.c_str()); }
    void stop(bool close_file) override {
        if (close_file)
            std::printf("bgm-stop %d %d %s\n", frame, globals.stage, track.empty() ? "-" : track.c_str());
    }
    void seek(const BgmEntry&, u32) override {}
    void play(bool, u32) override {}
    void pause() override {}
    void resume() override {}
    void halt() override {}
    void set_volume(i32) override {}
    void switch_loop(const BgmEntry&) override {}
    double position_seconds() override { return 0.0; }
    void restart_at(double) override {}
};

}  // namespace

int main(int argc, char** argv) {
    if (argc < 2) return fail("usage: harness <command> ...");
    const std::string command = argv[1];
    if (command == "runtime-regressions" && argc >= 4) {
        std::vector<u8> bytes;
        if (!read_file(argv[2], bytes)) return fail("read DAT");
        auto session = std::make_unique<GameSession>();
        if (!session->open(bytes.data(), u32(bytes.size())) || !session->begin_boot()) return fail(session->failure.c_str());
        auto step = [&](u32 input, int frames) {
            session->injected_input = input;
            for (int i = 0; i < frames; ++i) if (!session->logic_step()) return false;
            return true;
        };
        if (!step(0, 330)) return fail(session->failure.c_str());
        session->title.screen = TitleScene::kManual;
        session->title.sub = 0;
        session->title.timer = 0;
        if (!step(0, 25) || session->title.help == nullptr || session->title.help->anm == nullptr) return fail("manual directory missing");
        auto& manual = *session->title.help;
        const auto load_page = manual.load_page;
        manual.load_page = [](i32) { return false; };
        if (!step(InputState::kShot, 1) || !step(0, 25) || manual.step != HelpScreen::Menu ||
            !session->animations.find(manual.item_vms[0])) return fail("missing first manual page trapped the directory");
        manual.load_page = load_page;
        if (!step(InputState::kShot, 1) || !step(0, 25)) return fail("manual first page");
        for (int page = 0; page < 9; ++page) {
            auto* help = session->title.help;
            const auto* res = session->resource("help.anm");
            if (!help || help->cursor.index != page || help->step != HelpScreen::Page || !session->animations.find(help->page_vm)) return fail("manual page state");
            if (!res || !res->entries.back().texture.present()) return fail("manual page pixels missing");
            const auto& pixels = res->entries.back().texture.bgra;
            std::printf("manual-page %d %016llx\n", page + 1, (unsigned long long)fnv1a64(pixels.data(), pixels.size()));
            if (page < 8 && (!step(InputState::kDown, 1) || !step(0, 45))) return fail("manual turn page");
        }
        manual.load_page = [](i32) { return false; };
        if (!step(InputState::kUp, 1) || !step(0, 45) || manual.step != HelpScreen::Menu ||
            manual.cursor.index != 7 || !session->animations.find(manual.item_vms[7])) {
            return fail("missing manual page while turning trapped the reader");
        }
        std::puts("manual page load failures kept the directory usable");
        session.reset(new GameSession());
        if (!session->open(bytes.data(), u32(bytes.size())) || !session->begin_boot()) return fail("ending boot");
        if (!step(0, 330)) return fail("ending title boot");
        session->supervisor.request(SceneId::Ending);
        if (!step(0, 121) || !step(InputState::kShot, 1) || !step(0, 1)) return fail("ending update");
        if (!session->ending_live || session->ending.finished || session->game.loading_vm != 0) return fail("ending prematurely skipped or loading retained");
        std::puts("ending-confirm keeps full script; loading dismissed");
        session.reset(new GameSession());
        if (!session->open(bytes.data(), u32(bytes.size()))) return fail("stage archive");
        session->globals.stage = 1;
        session->globals.set_mode(0);
        if (!session->start_game_direct()) return fail(session->failure.c_str());
        if (!step(0, 10)) return fail("stage one");
        session->drain_sound();
        const auto first = session->music.current;
        session->globals.stage = 2;
        session->supervisor.request(SceneId::NextStage);
        if (!step(0, 200)) return fail(session->failure.c_str());
        session->drain_sound();
        if (session->music.current == first || session->music.current != std::string(session->game.entry->bgm_name) + ".wav") return fail("stage BGM not switched");
        std::printf("stage-bgm %s -> %s\n", first.c_str(), session->music.current.c_str());
        if (!step(InputState::kEscape, 1) || !step(0, 18) || session->menu.state != GameMenu::MainMenu) {
            return fail("pause menu did not open");
        }
        auto& pause_menu = session->menu;
        const auto load_pause_help = pause_menu.ctx.load_help_anm;
        pause_menu.ctx.load_help_anm = []() -> AnmFile* { return nullptr; };
        for (int index = 0; index < GameMenu::Manual; ++index) {
            if (!step(InputState::kDown, 1) || !step(0, 1)) return fail("pause menu navigation");
        }
        if (pause_menu.cursor.index != GameMenu::Manual || !step(InputState::kShot, 1) || !step(0, 25) ||
            pause_menu.state != GameMenu::HelpPages || pause_menu.help == nullptr) return fail("pause manual did not open");
        if (!step(InputState::kBomb, 1) || !step(0, 1) ||
            pause_menu.state != GameMenu::MainMenu || pause_menu.help != nullptr) {
            return fail("missing pause manual bank trapped the pause menu");
        }
        std::puts("pause manual can be cancelled when its animation bank is missing");
        pause_menu.ctx.load_help_anm = load_pause_help;
        if (!step(InputState::kShot, 1) || !step(0, 44) ||
            !pause_menu.help || pause_menu.help->step != HelpScreen::Menu) return fail("pause manual directory");
        for (u32 id : pause_menu.help->item_vms) {
            const auto* item = session->animations.find(id);
            if (!item || item->entity_offset.x != 32.0f || item->entity_offset.y != 0.0f) return fail("pause manual directory offset");
        }
        if (!step(InputState::kShot, 1) || !step(0, 24) ||
            pause_menu.help->step != HelpScreen::Page) return fail("pause manual first page");
        const auto* first_page = session->animations.find(pause_menu.help->page_vm);
        if (!first_page || first_page->entity_offset.x != 32.0f || first_page->entity_offset.y != 0.0f) {
            return fail("pause manual page offset");
        }
        std::puts("pause manual directory and first page use horizontal offsets");
        session.reset(new GameSession());
        if (!session->open(bytes.data(), u32(bytes.size())) || !session->begin_boot()) return fail("demo boot failed");
        session->demo_directory = argv[3];
        auto play_demo = [&](i32 stage) {
            for (int i = 0; i < 2200 && session->supervisor.current != SceneId::Game; ++i) {
                if (!step(0, 1)) return false;
            }
            if (session->supervisor.current != SceneId::Game || (session->globals.flags & 0x40u) == 0 ||
                session->globals.stage != stage) return false;
            return step(0, 4000) && session->supervisor.current == SceneId::Title &&
                session->title.screen == TitleScene::kMainMenu && (session->globals.flags & 0x40u) == 0;
        };
        for (const i32 stage : {3, 1, 2, 3}) {
            if (!play_demo(stage)) return fail("embedded demo rotation");
            std::printf("embedded-demo played stage %d and returned to title\n", stage);
        }
        auto& archive = session->archive();
        const i32 demo_index = archive.find("demo2.rpy");
        if (demo_index < 0) return fail("demo removal fixture");
        archive.entries[size_t(demo_index)].name = "hidden-demo2.rpy";
        if (!step(0, 1850) || session->supervisor.current != SceneId::Title ||
            !session->supervisor.title_menu_live || session->title.screen != TitleScene::kMainMenu ||
            session->title.pending_demo >= 0 || session->globals.next_demo_index != 2 ||
            (session->globals.flags & 0x40u) != 0 || session->music.current != "th16_01.wav") {
            return fail("missing idle demo broke title");
        }
        if (!step(InputState::kShot, 1) || !step(0, 30) ||
            session->title.screen != TitleScene::kDifficulty) {
            return fail("title input after missing idle demo");
        }
        std::puts("missing idle demo kept the title and accepted game start");
        if (!step(InputState::kBomb, 1) || !step(0, 70) || session->title.screen != TitleScene::kMainMenu) {
            return fail("title input after demo recovery did not return to the menu");
        }
        std::vector<u8> demo;
        const i32 next_demo = archive.find("demo3.rpy");
        if (next_demo < 0 || !archive.read(u32(next_demo), demo)) return fail("demo fallback fixture");
        const auto demo_path = session->demo_directory + "/demo3.rpy";
        FILE* demo_file = std::fopen(demo_path.c_str(), "wb");
        if (!demo_file) return fail("open demo fallback fixture");
        const size_t written = std::fwrite(demo.data(), 1, demo.size(), demo_file);
        if (std::fclose(demo_file) != 0 || written != demo.size()) return fail("write demo fallback fixture");
        auto& damaged_demo = archive.entries[size_t(next_demo)];
        damaged_demo.size = damaged_demo.compressed = 1;
        if (!play_demo(2)) return fail("damaged idle demo did not fall back to disk");
        std::puts("damaged embedded demo used the disk fallback in the next slot");

        session = std::make_unique<GameSession>();
        session->practice_enabled = true;
        int stage_panel_opens = 0;
        session->open_practice = [&](int, int spell) {
            if (spell >= 0) return false;
            ++stage_panel_opens;
            return true;
        };
        if (!session->open(bytes.data(), u32(bytes.size())) || !session->begin_boot() || !step(0, 330))
            return fail("practice title boot");
        for (int i = 0; session->title.cursor.index != 2 && i < 6; ++i)
            if (!step(InputState::kDown, 1) || !step(0, 1)) return fail("select Practice");
        if (session->title.cursor.index != 2) return fail("Practice title item missing");
        for (const auto next : {TitleScene::kDifficulty, TitleScene::kShot, TitleScene::kSeason, TitleScene::kStage}) {
            if (!step(InputState::kShot, 1) || !step(0, 36) || session->title.screen != next)
                return fail("practice title selection flow");
        }
        if (stage_panel_opens != 1 || session->game_live)
            return fail("thprac requires an extra stage confirmation");
        session->title.cancel_stage_practice();
        if (!step(0, 20) || session->title.screen != TitleScene::kSeason)
            return fail("thprac Back did not return to season selection");
        if (!step(InputState::kShot, 1) || !step(0, 36) || stage_panel_opens != 2 || session->game_live)
            return fail("thprac options did not reopen after season confirmation");
        session->practice_selection.active = true;
        session->practice_selection.stage = 2;
        session->title.start_custom_practice(session->practice_selection);
        if (!step(0, 2) || !session->game_live || session->globals.stage != 2)
            return fail("practice stage did not come from the thprac options");
        std::puts("thprac stage options open before stage confirmation and Back returns to the season");

        const auto return_to_practice = [&]() {
            if (!step(0, 160) || !step(InputState::kEscape, 1) || !step(0, 55) ||
                session->menu.state != GameMenu::MainMenu)
                return false;
            if (!step(InputState::kDown, 1) || session->menu.cursor.index != GameMenu::ToTitle ||
                !step(InputState::kShot, 1) || !step(0, 35) ||
                session->menu.state != GameMenu::ConfirmRestart)
                return false;
            return step(InputState::kUp, 1) && step(InputState::kShot, 1) && step(0, 70) &&
                   !session->game_live && session->supervisor.current == SceneId::Title &&
                   session->title.screen == TitleScene::kStage;
        };
        if (!return_to_practice() || stage_panel_opens != 3)
            return fail("stage practice did not return to its options");
        session->title.cancel_stage_practice();
        if (!step(0, 20) || !step(InputState::kRight, 1) || !step(InputState::kShot, 1) ||
            !step(0, 36) || session->globals.season != 1 || stage_panel_opens != 4)
            return fail("choose a different subseason for Extra practice");
        const i32 selected_difficulty = session->globals.difficulty;
        if (session->scores.extra_unlocked()) return fail("Extra practice regression requires a locked Extra");
        session->practice_selection.active = true;
        session->practice_selection.stage = 7;
        session->title.start_custom_practice(session->practice_selection);
        if (!step(0, 2) || !session->game_live || session->globals.stage != 7 ||
            session->globals.difficulty != 4 || session->globals.season != 4)
            return fail("Extra practice did not start");
        if (!return_to_practice() || stage_panel_opens != 5 ||
            session->globals.difficulty != selected_difficulty || session->globals.season != 1)
            return fail("Extra practice did not restore the selected difficulty and subseason");
        session->title.cancel_stage_practice();
        if (!step(0, 20) || session->title.screen != TitleScene::kSeason || session->title.cursor.index != 1)
            return fail("Extra practice options did not return to the selected subseason");
        std::puts("thprac Extra practice returns with Extra locked and restores the selected difficulty and subseason");
        return 0;
    }
    if (command == "rng" && argc >= 4) {
        Rng rng{u16(std::strtoul(argv[2], nullptr, 0))};
        const int steps = std::atoi(argv[3]);
        for (int i = 0; i < steps; ++i) {
            const u32 v = rng.next32();
            std::printf("%u %u %u\n", v, rng.seed, rng.calls);
        }
        return 0;
    }
    if (command == "rng16" && argc >= 4) {
        Rng rng{u16(std::strtoul(argv[2], nullptr, 0))};
        const int steps = std::atoi(argv[3]);
        for (int i = 0; i < steps; ++i) {
            const u16 v = rng.next16();
            std::printf("%u %u %u\n", v, rng.seed, rng.calls);
        }
        return 0;
    }
    if (command == "rng-float" && argc >= 4) {
        const u16 seed = u16(std::strtoul(argv[2], nullptr, 0));
        const int steps = std::atoi(argv[3]);
        Rng a{seed}, b{seed}, c{seed};
        for (int i = 0; i < steps; ++i)
            std::printf("%u %u %u\n", bits(a.unit()), bits(b.signed_unit()), bits(c.angle()));
        return 0;
    }
    if (command == "text-paint-flag") {
        // 0x46d990：即便精灵矩形无效也置 flags_lo bit0；有矩形才入队
        AnmManager animations;
        AnmVm vm;
        vm.flags_lo = 0;
        std::vector<TextIntoTextureRequest> queue;
        text_paint_vm(animations, vm, 0xffffffu, 0u, 0, 0, 0, "test", &queue);
        std::printf("flag=%u queued=%zu height0=%d height8=%d\n", vm.flags_lo & 1u, queue.size(),
                    text_font_height(0), text_font_height(8));
        return 0;
    }
    if (command == "text-raster") {
        // 0x459240：合成字形源（每次 TextOut 在 (x, y) 点一个满覆盖像素）记录调用序并给出各遍结果
        struct DotGlyphs final : TextGlyphSource {
            bool alt = false;
            bool meiryo() const override { return alt; }
            void text_out(TextDib& dib, i32 font, i32 x, i32 y, u32 color, const char* bytes, i32 len) override {
                std::printf("out font=%d x=%d y=%d color=%06x len=%d [", font, x, y, color, len);
                for (i32 i = 0; i < len; ++i) std::printf("%02x", u8(bytes[i]));
                std::printf("]\n");
                if (x >= 0 && x < TextDib::kWidth && y >= 0 && y < TextDib::kAllocRows)
                    dib.pixels[size_t(y) * TextDib::kWidth + size_t(x)] =
                        text_dib_blend(dib.pixels[size_t(y) * TextDib::kWidth + size_t(x)], color, 255);
            }
        } glyphs;
        TextDib dib;
        std::vector<u16> rect;
        i32 w = 0, h = 0;
        auto px = [&](i32 x, i32 y) { return unsigned(dib.pixels[size_t(y) * TextDib::kWidth + size_t(x)]); };
        TextIntoTextureRequest req;
        req.text = "AB";
        req.font = 0;
        req.height = 17;
        req.color = 0xc08040;
        req.outline = 0x102030;
        req.shadow = true;
        req.x = 10;
        req.right = 16;
        req.bottom = 8;
        std::printf("case whole-shadow\n");
        text_raster_paint(req, glyphs, dib, rect, w, h);
        std::printf("px12_2=%04x px13_2=%04x px13_1=%04x px15_2=%04x rect=%dx%d r12_2=%04x\n", px(12, 2), px(13, 2),
                    px(13, 1), px(15, 2), w, h, unsigned(rect[2 * w + 12]));
        std::printf("case spaced\n");
        req.text = "\x82\xa0\x82\xa2x";
        req.spacing = 40;
        text_raster_paint(req, glyphs, dib, rect, w, h);
        std::printf("case edge\n");
        req.text = "A";
        req.spacing = 0;
        req.shadow = false;
        req.color = 0xffffff;
        req.x = -1;
        text_raster_paint(req, glyphs, dib, rect, w, h);
        std::printf("px0_2=%04x px1_2=%04x px2_2=%04x px1_1=%04x px0_1=%04x\n", px(0, 2), px(1, 2), px(2, 2), px(1, 1),
                    px(0, 1));
        std::printf("case meiryo\n");
        glyphs.alt = true;
        req.x = 4;
        req.font = 0;
        text_raster_paint(req, glyphs, dib, rect, w, h);
        std::printf("font0 r0_6=%04x\n", unsigned(rect[size_t(0) * w + 6]));
        req.font = 2;
        text_raster_paint(req, glyphs, dib, rect, w, h);
        std::printf("font2 r2_6=%04x\n", unsigned(rect[size_t(2) * w + 6]));
        // 换行时必须用整块透明纹理盖住上一句，不能复用旧字形或缩小更新区域。
        req.presentation = TextPresentation::Dialogue;
        req.shadow = true;
        for (const char* blank : {"  ", ""}) {
            req.text = blank;
            std::fill(rect.begin(), rect.end(), u16(0xffff));
            text_raster_paint(req, glyphs, dib, rect, w, h);
            if (w != 16 || h != 8 || rect.size() != 128 ||
                std::any_of(rect.begin(), rect.end(), [](u16 p) { return p != 0; })) return fail("dialogue clear");
        }
        return 0;
    }
    if (command == "spell-table") {
        // 0x4560b0：按难度字节重排；lock 参数时验证未解锁 → -1
        ScoreFile scores;
        const bool lock = argc >= 3 && std::strcmp(argv[2], "lock") == 0;
        if (!lock) {
            for (int id = 0; id < ScoreFile::kSpellRecords; ++id)
                scores.blocks[ScoreFile::kAllShotsBlock].spells[id].attempts[0] = 1;
        }
        i32 out[5];
        // group2 slot0：表 {20,21} 难度 2/3 → 槽 2/3
        SpellPracticeTable::fill_slot_ids(2, 0, out, &scores);
        std::printf("g2s0 %d %d %d %d %d\n", out[0], out[1], out[2], out[3], out[4]);
        if (!lock) {
            scores.blocks[0].spells[20].high_score = 123450;
            scores.blocks[0].spells[20].captures[1] = 2;
            scores.blocks[0].spells[20].attempts[1] = 5;
            scores.update_spell_high_score(0, 20, 999999);
            std::printf("high %u caps %u/%u\n", scores.blocks[0].spells[20].high_score,
                        scores.blocks[0].spells[20].captures[1], scores.blocks[0].spells[20].attempts[1]);
        }
        return 0;
    }
    if (command == "ending-smoke" && argc >= 4) {
        const char* path = argv[2];
        const int frames = std::atoi(argv[3]);
        bool extra = false;
        bool noskip = true;
        int clear_at = -1;
        int draw_from = 1;
        i32 difficulty = 1;
        i32 score = 0;
        i32 shot = 0;
        i32 continues = 0;
        i32 ending_seen = 0;
        u32 config_flags = 0;
        bool dump_ascii = false;
        bool ending_clock = false;
        const char* replay_dir = nullptr;
        const char* playback_path = nullptr;
        const char* draw_path = nullptr;
        std::unordered_map<int, u32> inject;
        for (int a = 4; a < argc; ++a) {
            if (std::strncmp(argv[a], "extra=", 6) == 0) extra = std::atoi(argv[a] + 6) != 0;
            else if (std::strncmp(argv[a], "noskip=", 7) == 0) noskip = std::atoi(argv[a] + 7) != 0;
            else if (std::strncmp(argv[a], "diff=", 5) == 0) difficulty = std::atoi(argv[a] + 5);
            else if (std::strncmp(argv[a], "score=", 6) == 0) score = std::atoi(argv[a] + 6);
            else if (std::strncmp(argv[a], "shot=", 5) == 0) shot = std::atoi(argv[a] + 5);
            else if (std::strncmp(argv[a], "continues=", 10) == 0) continues = std::atoi(argv[a] + 10);
            else if (std::strncmp(argv[a], "ending-seen=", 12) == 0) ending_seen = std::atoi(argv[a] + 12);
            else if (std::strncmp(argv[a], "config=", 7) == 0) config_flags = u32(std::strtoul(argv[a] + 7, nullptr, 0));
            else if (std::strcmp(argv[a], "ascii") == 0) dump_ascii = true;
            else if (std::strcmp(argv[a], "ending-clock") == 0) ending_clock = true;
            else if (std::strncmp(argv[a], "replay_dir=", 11) == 0) replay_dir = argv[a] + 11;
            else if (std::strncmp(argv[a], "playback=", 9) == 0) playback_path = argv[a] + 9;
            else if (std::strncmp(argv[a], "draw=", 5) == 0) draw_path = argv[a] + 5;
            else if (std::strncmp(argv[a], "draw-from=", 10) == 0) draw_from = std::atoi(argv[a] + 10);
            else if (std::strncmp(argv[a], "clear-at=", 9) == 0) clear_at = std::atoi(argv[a] + 9);
            else {
                int f = 0; u32 bits = 0;
                if (std::sscanf(argv[a], "%d:%x", &f, &bits) == 2) inject[f] = bits;
            }
        }
        std::vector<u8> bytes;
        if (!read_file(path, bytes)) return 1;
        GameSession session;
        session.config_flags = config_flags;
        if (!session.open(bytes.data(), u32(bytes.size()))) { std::fprintf(stderr, "%s\n", session.failure.c_str()); return 1; }
        RecordingDevice device;
        const auto close_draw = [](std::FILE* file) { std::fclose(file); };
        std::unique_ptr<std::FILE, decltype(close_draw)> draw_file(nullptr, close_draw);
        if (draw_path != nullptr) {
            draw_file.reset(std::fopen(draw_path, "w"));
            if (!draw_file) return fail("cannot open ending draw output");
            session.attach_device(&device);
        }
        if (clear_at < 0) {
            if (!session.begin_boot()) return fail(session.failure.c_str());
            if (draw_file || extra) {
                // Start the ending probe from the same settled title as the Oracle.
                for (int f = 0; f < 312; ++f) {
                    device.begin_frame();
                    if (!session.logic_step()) return fail(session.failure.c_str());
                }
            }
        }
        if (shot < 0 || shot >= 4 || continues < 0 || difficulty < 0 || difficulty >= 5 ||
            ending_seen < 0 || ending_seen > 2) return 1;
        session.globals.shot = shot;
        session.globals.shot_aux = 0;
        session.globals.continues = continues;
        session.globals.difficulty = difficulty;
        session.globals.score = score;
        // View history at entry: first ending, another ending seen, or this ending already seen.
        if (ending_seen > 0) session.scores.stats.any_ending_seen = 1;
        if (ending_seen == 2) session.scores.stats.ending_seen[shot * 2 + (continues != 0)] = 1;
        if (replay_dir != nullptr) session.demo_directory = replay_dir;
        if (playback_path != nullptr && clear_at < 0) return fail("playback requires clear-at");
        if (clear_at >= 0) {
            if (extra != (difficulty == 4)) return fail("clear-at difficulty and Extra must agree");
            session.globals.stage = session.globals.stage_copy = extra ? 7 : 6;
            session.globals.season = extra ? 4 : 0;
            session.globals.replay_slot = -1;
            session.supervisor.boot_frames = Supervisor::kBootHoldFrames;
            if (playback_path != nullptr) {
                if (!session.load_replay_file(playback_path)) return fail(session.failure.c_str());
                session.apply_replay_start(-1);
            }
            if (!session.start_game_direct(playback_path != nullptr ? 1 : 0)) return fail(session.failure.c_str());
        } else {
            session.supervisor.request(extra ? SceneId::ExtraEnding : SceneId::Ending);
            // The menu-only Extra probes begin after the title worker is armed.
            if (extra && !session.logic_step()) return fail(session.failure.c_str());
        }
        int replay_menu_frame = 0;
        int replay_title_frame = 0;
        int clear_extend_sounds = 0;
        for (int f = 0; f < frames; ++f) {
            if (f == clear_at) {
                session.globals.score = score;
                const size_t previous_sfx = session.sfx_events.ids.size();
                session.game.gui.stage_clear();
                clear_extend_sounds = int(std::count(session.sfx_events.ids.begin() + previous_sfx,
                                                     session.sfx_events.ids.end(), 0x11));
            }
            session.injected_input = inject.count(f) ? inject[f] : 0;
            session.ending.smoke_skip = !noskip;
            if (draw_file) device.begin_frame();
            if (!session.logic_step()) { std::fprintf(stderr, "%s\n", session.failure.c_str()); return 1; }
            if (playback_path != nullptr) {
                if (replay_menu_frame == 0 && session.menu.mode != GameMenu::Closed) replay_menu_frame = f + 1;
                if (replay_title_frame == 0 && session.supervisor.current == SceneId::Title) replay_title_frame = f + 1;
            }
            if (draw_file && f + 1 >= draw_from) device.write_frame(draw_file.get(), f + 1);
            session.ending.smoke_skip = !noskip;
        }
        std::printf("scene=%d ending_live=%d ending_index=%d finished=%d title_live=%d title_screen=%d "
                    "title_origin=%d color=%x lines=%d paints=%d bgm=%s msg=%s current_bgm=%s loading=%d\n",
                    int(session.supervisor.current), session.ending_live ? 1 : 0, session.ending.ending_index,
                    session.ending.finished ? 1 : 0, session.supervisor.title_menu_live ? 1 : 0,
                    int(session.title.screen), session.globals.title_origin,
                    session.ending.text_color, session.ending.lines_written, session.ending.text_paint_count,
                    session.ending.last_bgm.empty() ? "-" : session.ending.last_bgm.c_str(),
                    session.ending.msg_name.c_str(),
                    session.music.current.empty() ? "-" : session.music.current.c_str(),
                    session.game.loading_vm != 0 ? 1 : 0);
        if (ending_clock)
            std::printf("ending script_time=%d wait=%d\n", session.ending.script_timer.current,
                        session.ending.wait_timer.current);
        if (!session.ending.last_text.empty()) std::printf("text_bytes=%zu\n", session.ending.last_text.size());
        if (playback_path != nullptr)
            std::printf("replay menu_frame=%d title_frame=%d extend_sounds=%d\n",
                        replay_menu_frame, replay_title_frame, clear_extend_sounds);
        for (const char* e : session.ending.events) std::printf("event %s\n", e);
        if (dump_ascii) {
            for (i32 i = 0; i < session.ascii.entry_count(); ++i) {
                const AsciiManager::Entry& e = session.ascii.entry(i);
                std::printf("ascii %.1f %.1f %08x %d [%s]\n", double(e.pos.x), double(e.pos.y), e.color,
                            e.shadow ? 1 : 0, e.text);
            }
        }
        std::printf("last_name=[%s] rank0=[%s]\n", session.scores.stats.last_name,
                    session.scores.blocks[session.globals.shot + session.globals.shot_aux].ranks[difficulty][0].name);
        for (const TitleScene::Event& e : session.title.events) {
            std::printf("title %s %d\n", e.kind, e.value);
        }
        return 0;
    }
    if (command == "title-demo-idle") {
        // 0x44af80：主菜单无输入 0x708 帧 → flags bit6 + scene 0xd + demo 下标轮转 %3
        GameGlobals g;
        TitleScene title;
        title.globals = &g;
        title.screen = TitleScene::kMainMenu;
        InputState in;
        std::vector<i32> demos;
        for (int f = 0; f < 0x708 * 4; ++f) {
            title.tick_idle_demo(in);
            if (title.pending_demo >= 0) {
                demos.push_back(title.pending_demo);
                title.pending_demo = -1;
                g.scene_request = -1;
            }
        }
        std::printf("demos=");
        for (size_t i = 0; i < demos.size(); ++i) std::printf("%s%d", i ? "," : "", demos[i]);
        std::printf(" flags=%x\n", g.flags);
        return 0;
    }
    if (command == "enemy-kill-all-tail" && argc >= 3) {
        std::vector<u8> bytes;
        if (!read_file(argv[2], bytes)) return fail("read DAT");
        auto session = std::make_unique<GameSession>();
        if (!session->open(bytes.data(), u32(bytes.size()))) return fail(session->failure.c_str());
        session->run_draw_chains = false;
        session->globals.stage = session->globals.stage_copy = 5;
        session->globals.difficulty = 2;
        session->globals.replay_slot = -1;
        if (!session->start_game_direct(0) || !session->logic_step()) return fail(session->failure.c_str());
        auto& enemies = session->game.enemies;
        EnemySpawnArgs args;
        args.pos = {0.0f, 100.0f, 0.0f};
        args.life = 150;
        Enemy* tail = enemies.spawn_enemy("ECir03", args);
        if (tail == nullptr) return fail(enemies.error.c_str());
        const u32 tail_id = tail->id;
        tail->death_sub = "ECir03DeadAttack1";
        enemies.kill_all(0, nullptr);
        const u32 child_id = enemies.last_id;
        if (child_id == tail_id) return fail("death script did not spawn a child");
        Enemy* child = enemies.find_id(child_id);
        if (child == nullptr) return fail("missing child after clear");
        const u32 flags_after_clear = child->flags;
        enemies.update(1.0f);
        child = enemies.find_id(child_id);
        if (child == nullptr) return fail("missing child after update");
        std::printf("{\"id\":%u,\"after_clear\":%u,\"after_update\":%u}\n",
                    child_id, flags_after_clear, child->flags);
        return 0;
    }
    if (command == "replay-check" && argc >= 4) {
        bool fast = false, draw = false;
        for (int i = 4; i < argc; ++i) {
            if (std::strcmp(argv[i], "fast") == 0) fast = true;
            else if (std::strcmp(argv[i], "draw") == 0) draw = true;
            else return fail("replay-check accepts fast and draw flags");
        }
        std::vector<u8> archive;
        ReplayFile replay;
        RecordingDevice device;
        auto session = std::make_unique<GameSession>();
        if (!read_file(argv[2], archive)) return fail("cannot read archive");
        if (!replay.open_file(argv[3]) || replay.stages.empty()) return fail(replay.error.c_str());
        if (!session->open(archive.data(), u32(archive.size())) || !session->load_replay_file(argv[3]))
            return fail(session->failure.c_str());
        session->run_draw_chains = draw;
        if (draw) session->attach_device(&device);
        session->apply_replay_start(-1);
        if (!session->start_game_direct(1)) return fail(session->failure.c_str());
        long long budget = 6000;
        for (const auto& segment : replay.stages) budget += segment.frames;
        struct StageResult { i32 stage, score, misses; };
        long long host_frames = 0;
        std::vector<StageResult> stages;
        stages.reserve(replay.stages.size());
        bool cleared = false;
        const char* reason = "budget";
        for (; host_frames < budget; ) {
            device.ops.clear();
            session->injected_input = fast ? InputState::kSkip : 0;
            if (!session->logic_step()) return fail(session->failure.c_str());
            ++host_frames;
            if (session->game_live) {
                const auto& globals = session->globals;
                // The clear bonus advances globals.stage before the next replay
                // segment is installed. Use the active stage for its final sample.
                const i32 stage = session->game.stage ? session->game.stage->stage_number : globals.stage;
                const StageResult result{stage, globals.score, globals.miss_count};
                if (stages.empty() || stages.back().stage != stage) {
                    stages.push_back(result);
                } else {
                    stages.back() = result;
                }
                cleared |= (session->game.flags & GameManager::kStageClear) != 0;
            }
            if (!session->game_live) { reason = "scene-exit"; break; }
            if (session->menu_live && session->menu.mode != GameMenu::Closed) { reason = "menu"; break; }
        }
        const auto& g = session->globals;
        const auto& player = session->game.player;
        const auto& visual = session->animations.visual_rng;
        const auto& logic = session->animations.game_rng;
        std::printf("{\"stop\":\"%s\",\"scene\":%d,\"stage\":%d,\"stage_frame\":%d,"
                    "\"score\":%d,\"recorded_score\":%d,\"lives\":%d,\"power\":%d,\"gauge\":%d,\"position\":[%d,%d],"
                    "\"visual_seed\":%u,\"visual_calls\":%u,\"game_seed\":%u,\"game_calls\":%u,"
                    "\"host_frames\":%lld,\"fast\":%s,\"draw\":%s,\"draw_calls\":%u,\"cleared\":%s,\"stages\":[",
                    reason, int(session->supervisor.current), g.stage, g.stage_frame, g.score,
                    read_i32(replay.user.data() + 0x14), g.lives,
                    g.power, g.season_gauge, player.fixed_x, player.fixed_y,
                    u32(visual.seed), visual.calls, u32(logic.seed), logic.calls, host_frames,
                    fast ? "true" : "false", draw ? "true" : "false", device.draws_total, cleared ? "true" : "false");
        for (size_t i = 0; i < stages.size(); ++i) std::printf("%s%d", i ? "," : "", stages[i].stage);
        std::printf("],\"stage_results\":[");
        for (size_t i = 0; i < stages.size(); ++i) {
            const auto& result = stages[i];
            std::printf("%s{\"stage\":%d,\"score\":%d,\"misses\":%d}",
                        i ? "," : "", result.stage, result.score, result.misses);
        }
        std::printf("]}\n");
        return std::strcmp(reason, "budget") == 0 ? 1 : 0;
    }
    if (command == "replay-info" && argc >= 3) {
        // 0x448c10：打印 name / stages / 每段 stage,seed,frames,input_nz,fps_len,first_held_frame
        ReplayFile file;
        if (!file.open_file(argv[2])) return fail(file.error.c_str());
        std::printf("%s stages=%d\n", file.name, file.stage_count);
        for (size_t i = 0; i < file.stages.size(); ++i) {
            const auto& s = file.stages[i];
            i32 nz = 0, first = -1;
            for (i32 f = 0; f < s.frames; ++f) {
                const u8* p = s.inputs.data() + size_t(f) * 6u;
                if (p[0] | p[1] | p[2] | p[3] | p[4] | p[5]) {
                    ++nz;
                    if (first < 0) first = f;
                }
            }
            u16 held0 = 0;
            if (first >= 0) std::memcpy(&held0, s.inputs.data() + size_t(first) * 6u, 2);
            std::printf("%zu stage=%d seed=%u frames=%d input_nz=%d fps=%zu first=%d held=0x%x\n",
                        i, int(s.stage), unsigned(s.rng_seed), s.frames, nz, s.fps.size(), first,
                        unsigned(held0));
        }
        return 0;
    }
    if (command == "replay-globals" && argc >= 3) {
        // 段头 +0x14 全局快照（0x447760 / 0x449030 读回口径）与 +0xc 自机定点坐标、+0x23c 低速标志、+0x290 新开局位
        ReplayFile file;
        if (!file.open_file(argv[2])) return fail(file.error.c_str());
        for (size_t i = 0; i < file.stages.size(); ++i) {
            const auto& s = file.stages[i];
            if (s.header.size() != ReplayFile::kStageHeaderSize) return fail("stage header missing");
            GameGlobals g;
            load_replay_globals(g, s.header.data() + kReplayGlobalsOffset);
            i32 px = 0, py = 0, focus = 0, flags = 0;
            std::memcpy(&px, s.header.data() + 0xc, 4);
            std::memcpy(&py, s.header.data() + 0x10, 4);
            std::memcpy(&focus, s.header.data() + 0x23c, 4);
            std::memcpy(&flags, s.header.data() + 0x290, 4);
            std::printf("%zu stage=%d shot=%d+%d season=%d diff=%d score=%d lives=%d/%d bombs=%d/%d power=%d/%d/%d "
                        "gauge=%d/%d pv=%d graze=%d replay_slot=%d pos=%d,%d focus=%d new_game=%d seed=%d frames=%d\n",
                        i, g.stage, g.shot, g.shot_aux, g.season, g.difficulty, g.score, g.lives, g.life_fragments,
                        g.bombs, g.bomb_fragments, g.power, g.power_max, g.power_per_level, g.season_gauge,
                        g.season_gauge_max, g.point_value, g.graze, g.replay_slot, px, py, focus, flags & 1,
                        i32(s.rng_seed), s.frames);
        }
        return 0;
    }
    if (command == "replay-roundtrip" && argc >= 3) {
        // decode → encode → decode：段表 / 输入字节一致（LZSS 字节可不同）
        ReplayFile a;
        if (!a.open_file(argv[2])) return fail(a.error.c_str());
        std::vector<u8> encoded;
        if (!a.encode(encoded)) return fail(a.error.c_str());
        ReplayFile b;
        if (!b.open(encoded.data(), u32(encoded.size()))) return fail(b.error.c_str());
        if (std::memcmp(a.name, b.name, 8) != 0) return fail("name mismatch");
        if (a.stage_count != b.stage_count || a.stages.size() != b.stages.size()) return fail("stage count");
        if (a.user != b.user) return fail("user mismatch");
        for (size_t i = 0; i < a.stages.size(); ++i) {
            if (a.stages[i].stage != b.stages[i].stage || a.stages[i].rng_seed != b.stages[i].rng_seed ||
                a.stages[i].frames != b.stages[i].frames || a.stages[i].inputs != b.stages[i].inputs ||
                a.stages[i].fps != b.stages[i].fps) {
                return fail("stage body mismatch");
            }
        }
        std::printf("ok stages=%d bytes=%zu\n", a.stage_count, encoded.size());
        return 0;
    }
    if (command == "replay-record-save" && argc >= 4) {
        // 合成短记录 → 写槽 → 再读回（校验 0x448400 路径与 DiskReplayStore）
        const char* dir = argv[2];
        const int slot = std::atoi(argv[3]);
        ReplayRecording rec;
        GameGlobals g;
        g.shot = 1;
        g.shot_aux = 0;
        g.difficulty = 1;
        g.season = 2;
        g.stage = 1;
        rec.begin_run(g, 0x12345678);
        rec.begin_stage(1, 0xabcd);
        for (int i = 0; i < 90; ++i) {
            const u16 held = u16((i & 1) ? 0x11 : 0x10);
            if (!rec.tick(held, u16(i == 0 ? held : 0), u16(i == 1 ? 0x1 : 0), 60)) return fail(rec.error.c_str());
        }
        if (!rec.write_slot(dir, slot, "PORTTEST", 123450, 1.25f)) return fail(rec.error.c_str());
        ReplaySummary summary;
        if (!ReplayRecording::slot_summary(dir, slot, summary)) return fail("slot_summary");
        char path[512];
        if (!replay_slot_path(dir, slot, path, sizeof(path))) return fail("missing slot file");
        ReplayFile file;
        if (!file.open_file(path)) return fail(file.error.c_str());
        std::printf("ok path=%s name=%.8s stages=%d frames=%d score_line_shot=%d\n", path, summary.name,
                    file.stage_count, file.stages.empty() ? 0 : file.stages[0].frames, summary.shot);
        return 0;
    }
    if (command == "replay-touch-live" && argc >= 4) {
        std::vector<u8> archive;
        if (!read_file(argv[2], archive)) return fail("cannot read archive");
        auto live = std::make_unique<GameSession>();
        live->save_directory = argv[3];
        live->run_draw_chains = false;
        if (!live->open(archive.data(), u32(archive.size()))) return fail(live->failure.c_str());
        live->globals.set_mode(0);
        live->globals.stage = 1;
        live->globals.difficulty = 1;
        if (!live->start_game_direct()) return fail(live->failure.c_str());

        std::vector<std::array<i32, 4>> expected;
        int first_drag = -1;
        constexpr int frame_count = 440;
        for (int frame = 0; frame < frame_count; ++frame) {
            const auto& player = live->game.player;
            if (first_drag < 0 && player.state == Player::kNormal) first_drag = frame;
            const int drag_frame = first_drag < 0 ? -1 : frame - first_drag;
            live->host_input = frame % 17 < 12 ? InputState::kShot : 0;
            live->host_touch = {};
            if (drag_frame == 0) live->host_touch = {PlayerTouch::Unlimited, 120 * 128, 220 * 128};
            if (drag_frame == 1) live->host_touch = {PlayerTouch::Unlimited, -150 * 128, 380 * 128};
            if (drag_frame >= 6 && drag_frame < 14) {
                live->host_touch = {PlayerTouch::Limited, 150 * 128, 350 * 128};
                live->host_input |= InputState::kSlow;
            }
            const i32 prior_x = player.fixed_x;
            if (!live->logic_step()) return fail(live->failure.c_str());
            if (live->host_touch.mode == PlayerTouch::Unlimited &&
                (player.fixed_x != live->host_touch.x || player.fixed_y != live->host_touch.y ||
                 std::abs(player.fixed_x - prior_x) <= 100 * 128)) return fail("unlimited drag did not reach target in one tick");
            if (live->host_touch.mode == PlayerTouch::Limited &&
                (player.fixed_x <= prior_x || player.fixed_x - prior_x > player.speed))
                return fail("limited drag did not respect speed");
            expected.push_back({player.fixed_x, player.fixed_y, live->globals.score, i32(live->game_input.held)});
        }
        if (first_drag < 0 || first_drag + 14 >= frame_count) return fail("player did not enter live gameplay");
        live->prepare_replay_save(1);
        if (!live->save_replay_slot(1, "TOUCH")) return fail(live->failure.c_str());
        char replay_path[512];
        if (!replay_slot_path(argv[3], 1, replay_path, sizeof(replay_path))) return fail("missing replay");
        ReplayFile replay;
        if (!replay.open_file(replay_path)) return fail(replay.error.c_str());
        if (replay.stages.size() != 1 || replay.stages[0].touches.size() != 10)
            return fail("unexpected touch stream");
        std::vector<u8> encoded;
        if (!replay.encode(encoded)) return fail(replay.error.c_str());
        ReplayFile invalid;
        if (invalid.open(encoded.data(), u32(encoded.size() - 1))) return fail("accepted truncated touch extension");

        auto playback = std::make_unique<GameSession>();
        playback->run_draw_chains = false;
        if (!playback->open(archive.data(), u32(archive.size())) || !playback->load_replay_file(replay_path))
            return fail(playback->failure.c_str());
        playback->apply_replay_start(-1);
        if (!playback->start_game_direct(1)) return fail(playback->failure.c_str());
        for (int frame = 0; frame < frame_count; ++frame) {
            if (!playback->logic_step()) return fail(playback->failure.c_str());
            const auto& player = playback->game.player;
            const std::array<i32, 4> actual = {
                player.fixed_x, player.fixed_y, playback->globals.score, i32(playback->game_input.held)
            };
            if (actual != expected[size_t(frame)]) {
                const auto& want = expected[size_t(frame)];
                std::fprintf(stderr, "Replay diverged at %d: position %d,%d score=%d held=%x; expected %d,%d score=%d held=%x\n",
                             frame, actual[0], actual[1], actual[2], u32(actual[3]),
                             want[0], want[1], want[2], u32(want[3]));
                return 1;
            }
        }
        std::printf("ok frames=%d touch_frames=%zu\n", frame_count, replay.stages[0].touches.size());
        return 0;
    }
    if (command == "replay-ff" && argc >= 5) {
        // 0x448e40：与 unicorn 直跑同口径（gm / loading / mode / held / +0x20c）
        const i32 mode = i32(std::atoi(argv[2]));
        const i32 counter = i32(std::atoi(argv[3]));
        const u32 held = u32(std::strtoul(argv[4], nullptr, 0));
        const bool gm = argc < 6 || std::atoi(argv[5]) != 0;
        const bool loading = argc >= 7 && std::atoi(argv[6]) != 0;
        const ChainResult r = replay_fast_forward_result(gm, loading, mode, held, counter);
        std::printf("%d\n", i32(r));
        return 0;
    }
    if (command == "replay-fps-timing") {
        ReplayFile replay;
        ReplayStageSegment& segment = replay.stages.emplace_back();
        segment.frames = 62;
        segment.inputs.resize(size_t(segment.frames) * 6);
        segment.fps = {60, 59, 58};
        ReplayPlaybackCursor cursor;
        for (i32 frame = 0; frame < segment.frames; ++frame) {
            u32 held = 0, pressed = 0, released = 0;
            u8 fps = 0;
            if (!replay_playback_step(replay, cursor, held, pressed, released, fps)) return fail("unexpected replay end");
            std::printf("%u\n", u32(fps));
        }
        return 0;
    }
    if (command == "replay-fps-color" && argc >= 3) {
        const u8 fps = u8(std::strtoul(argv[2], nullptr, 0));
        std::printf("%u\n", replay_fps_color(fps));
        return 0;
    }
    if (command == "global-fps-color" && argc >= 3) {
        const float fps = float(std::atof(argv[2]));
        std::printf("%u\n", global_fps_color(fps));
        return 0;
    }
    if (command == "spell-time-encode" && argc >= 3) {
        // 0x417bc0 尾：秒.百分秒 → +0xa4；再经 0x426840 口径自检
        const double sec = std::atof(argv[2]);
        const i32 enc = Spellcard::encode_spell_time(sec);
        const i32 whole = i32(sec);
        const i32 hundredths = i32((sec - double(whole)) * 100.0);
        const i32 s = ((enc / 100) % 1000 + 0x3a6) % 1000;
        const i32 h = (enc % 100 + 0x43) % 100;
        const bool ok = (enc / 100000 - 0x16 == s + h) && s == whole && h == hundredths;
        std::printf("enc=%d s=%d h=%d ok=%d\n", enc, s, h, ok ? 1 : 0);
        return ok ? 0 : 1;
    }
    if (command == "sound-script" && argc >= 3) {
        // 音效请求队列（tools/oracle/sound-oracle.py 同口径）：ops 逐条执行，假缓冲记录每次方法调用
        struct LogOutput final : SoundOutput {
            std::vector<bool> missing = std::vector<bool>(kSoundVoiceCount, false);
            std::vector<bool> on = std::vector<bool>(kSoundVoiceCount, false);
            bool available(i32 v) const override { return !missing[size_t(v)]; }
            bool playing(i32 v) override { std::printf("%d status\n", v); return on[size_t(v)]; }
            void stop(i32 v) override { on[size_t(v)] = false; std::printf("%d stop\n", v); }
            void set_position(i32 v, u32 b) override { std::printf("%d position %d\n", v, i32(b)); }
            void set_pan(i32 v, i32 pan) override { std::printf("%d pan %d\n", v, pan); }
            void set_volume(i32 v, i32 vol) override { std::printf("%d volume %d\n", v, vol); }
            void play(i32 v, u32 flags) override { on[size_t(v)] = true; std::printf("%d play %u\n", v, flags); }
        } out;
        SoundEffects sound;
        sound.output = &out;
        for (int a = 3; a < argc; ++a) {
            if (std::strncmp(argv[a], "master=", 7) == 0) sound.master_volume = std::atoi(argv[a] + 7);
            else if (std::strcmp(argv[a], "disabled") == 0) sound.enabled = false;
            else if (std::strncmp(argv[a], "missing=", 8) == 0) {
                for (const char* p = argv[a] + 8; *p != '\0';) {
                    out.missing[size_t(std::atoi(p))] = true;
                    while (*p != '\0' && *p != ',') ++p;
                    if (*p == ',') ++p;
                }
            }
        }
        std::string ops = argv[2];
        size_t at = 0;
        while (at <= ops.size()) {
            const size_t end = std::min(ops.find(',', at), ops.size());
            const std::string op = ops.substr(at, end - at);
            at = end + 1;
            if (op.empty()) continue;
            const char kind = op[0];
            const char* rest = op.size() > 2 ? op.c_str() + 2 : "";
            if (kind == 'p') sound.play(std::atoi(rest));
            else if (kind == 'a') {
                const i32 id = std::atoi(rest);
                const char* colon = std::strchr(rest, ':');
                sound.play_at(id, colon != nullptr ? float(std::atof(colon + 1)) : 0.0f);
            } else if (kind == 's') sound.stop(std::atoi(rest));
            else if (kind == 'P') sound.process();
            else if (kind == 'S') sound.suspend();
            else if (kind == 'R') sound.resume();
            else return fail("unknown sound op");
            std::printf("-- %s\n", op.c_str());
        }
        return 0;
    }
    if (command == "spell-time-replay" && argc >= 3) {
        // 0x417bc0：记录局把 +0xa4 写进段头槽（按 +0x88 计次），回放局读回；校验 0x417530 不符 → 0x6ad1584
        const double sec = std::atof(argv[2]);
        std::vector<i32> slots;
        auto run = [&](bool playback, i32 tamper) {
            Spellcard s;
            s.replay_playback = playback;
            s.record_time = [&](i32 index, i32 value) { if (i32(slots.size()) <= index) slots.resize(size_t(index) + 1); slots[size_t(index)] = value; };
            s.replay_time = [&](i32 index) { return index < i32(slots.size()) ? slots[size_t(index)] + tamper : 0; };
            for (int k = 0; k < 2; ++k) {
                s.flags = Spellcard::kActive;
                s.wall_clock_seconds = 10.0 + k * 100.0;
                s.tick_realtime();
                s.flags &= ~Spellcard::kActive;
                s.wall_clock_seconds = 10.0 + k * 100.0 + sec * (k + 1);
                s.tick_realtime();
                std::printf("%s%s[%d]=%d count=%d\n", playback ? "play" : "rec", tamper ? "-tampered" : "", k, s.time_record, s.capture_count);
            }
        };
        run(false, 0);
        run(true, 0);
        run(true, 1);
        return 0;
    }
    if (command == "frame-timer" && argc >= 2) {
        // 合成墙钟：每逻辑帧 +1/60，跑满 ≥1s 后打印 fps / slow
        FrameTimer timer;
        const i32 frames = argc >= 3 ? std::atoi(argv[2]) : 120;
        for (i32 i = 0; i < frames; ++i) {
            timer.tick(double(i) / 60.0, 0, true, false);
        }
        std::printf("fps=%.3f slow=%.3f window=%d good=%.1f total=%.1f\n", double(timer.fps),
                    double(timer.slow_rate()), timer.window_frames, timer.elapsed_good, timer.elapsed_total);
        return 0;
    }
    if (command == "pad-input-bits") {
        // 0x4018e0：默认表 {0,1,2,5,...,3} 下按钮位图 → 输入位
        GameGlobals g;
        std::printf("b0=%x b1=%x b2=%x b5=%x b3=%x none=%x\n", g.pad_input_bits(1u << 0), g.pad_input_bits(1u << 1),
                    g.pad_input_bits(1u << 2), g.pad_input_bits(1u << 5), g.pad_input_bits(1u << 3), g.pad_input_bits(1u << 4));
        g.pad_buttons[0] = -1;
        std::printf("unbound=%x\n", g.pad_input_bits(1u << 0));
        return (GameGlobals().pad_input_bits(1u << 3) == InputState::kRelease && g.pad_input_bits(1u << 0) == 0) ? 0 : 1;
    }
    if (command == "config-file" && argc >= 3) {
        // 0x43c050：读 → 校验 → 回写；参数为 th16.cfg 路径（不存在则落默认并创建）
        GameSession session;
        session.config_path = argv[2];
        const bool valid = session.load_config();
        const GameGlobals& g = session.globals;
        std::printf("valid=%d bgm=%u se=%u opt=%u input=%x win=%u bgm_mode=%u se_on=%u res=%u skip=%u pad=", valid ? 1 : 0,
                    unsigned(g.bgm_volume), unsigned(g.se_volume), unsigned(g.option_flags), g.input_config,
                    unsigned(g.window_mode), unsigned(g.bgm_mode), unsigned(g.se_enabled), unsigned(g.resolution),
                    unsigned(g.frame_skip));
        for (int i = 0; i < GameGlobals::kPadButtonCount; ++i) std::printf("%s%d", i ? "," : "", int(g.pad_buttons[i]));
        std::printf("\n");
        u8 image[config::kSize];
        config::encode(g, image);
        std::printf("image=");
        for (u8 b : image) std::printf("%02x", b);
        std::printf("\n");
        return 0;
    }
    if (command == "screen-fade" && argc >= 6) {
        // kind 4 / 6 / 7 / 9 更新函数对拍：每行 frame alpha alive
        const i32 kind = i32(std::atoi(argv[2]));
        const i32 duration = i32(std::atoi(argv[3]));
        const u32 color = u32(std::strtoul(argv[4], nullptr, 0));
        const int frames = std::atoi(argv[5]);
        const i32 extra = argc >= 7 ? i32(std::atoi(argv[6])) : (kind == 4 ? 1 : 0);
        ScreenFade fade;
        fade.kind = kind;
        fade.duration = duration;
        fade.timer.reset();
        if (kind == 4) {
            fade.color = u32(extra);
            fade.color_aux = (color & 0xffffffu) | 0xff000000u;
            fade.alpha = 0xff;
        } else if (kind == 6 || kind == 7) {
            fade.color = color;
            fade.mode_flag = extra;
        } else if (kind == 9) {
            fade.color = color;
            fade.alpha = 0xff;
        } else {
            return fail("screen-fade: kind must be 4/6/7/9");
        }
        for (int f = 0; f < frames; ++f) {
            bool alive = true;
            if (kind == 4) alive = screen_fade_from_aux_step(fade, 0, 1.0f);
            else if (kind == 6 || kind == 7) alive = screen_fade_half_step(fade, 1.0f);
            else alive = screen_fade_hold_step(fade, 0, 1.0f);
            std::printf("%d %d %d\n", f, fade.alpha, alive ? 1 : 0);
            if (!alive) break;
        }
        return 0;
    }
    if (command == "chain-self-remove") {
        ChainManager chains;
        ChainEntry* self = nullptr;
        auto lifetime = std::make_shared<int>(0);
        const std::weak_ptr<int> observer = lifetime;
        std::string trace;
        bool alive_after_remove = false;
        self = chains.create([&, lifetime, calls = 0]() mutable {
            trace += char('0' + ++calls);
            if (calls == 2) {
                chains.remove(self);
                alive_after_remove = !observer.expired();
                ++*lifetime;
            }
            return ChainResult::Continue;
        }, 1, true);
        lifetime.reset();
        ChainEntry* next = chains.create([&]() {
            trace += 'F';
            return ChainResult::Continue;
        }, 2, true);
        chains.enable(self);
        chains.enable(next);
        chains.run_update();
        chains.run_update();
        std::printf("trace=%s alive=%d released=%d count=%u\n", trace.c_str(),
                    alive_after_remove, observer.expired(), chains.update_count());
        return 0;
    }
    if (command == "chain-demo") {
        // ChainManager 语义自检：优先级排序、启用位、Remove/Restart 返回码（0x401460 走法）
        ChainManager chains;
        std::string trace;
        int restarts = 0;
        ChainEntry* a = chains.create([&]() { trace += "A"; return ChainResult::Continue; }, 5, true);
        ChainEntry* b = chains.create([&]() { trace += "B"; return ChainResult::Remove; }, 1, true);
        ChainEntry* c = chains.create([&]() {
            trace += "C";
            return restarts++ == 0 ? ChainResult::Restart : ChainResult::Continue;
        }, 3, true);
        ChainEntry* d = chains.create([&]() { trace += "D"; return ChainResult::Continue; }, 7, true);
        chains.enable(a); chains.enable(b); chains.enable(c);  // d 未启用
        const i32 r1 = chains.run_update();
        trace += "|";
        const i32 r2 = chains.run_update();
        chains.enable(d);
        chains.disable(a);
        trace += "|";
        const i32 r3 = chains.run_update();
        std::printf("%s r=%d,%d,%d count=%u\n", trace.c_str(), r1, r2, r3, chains.update_count());
        return 0;
    }
    if (command == "frame-clock" || command == "room-clock") {
        // FrameClock：按给定墙钟序列（秒）输出每次应执行的逻辑步数
        FrameClock clock;
        std::string out;
        const bool sampling = command == "room-clock" && argc > 2 && std::string(argv[2]) == "--sampling";
        const bool predicted = command == "room-clock" && argc > 2 && std::string(argv[2]) == "--predicted";
        for (int a = sampling || predicted ? 3 : 2; a < argc; ++a) {
            const double now = std::atof(argv[a]);
            const u32 steps = command == "room-clock" ? clock.begin_network_frame(now) : clock.begin_frame(now);
            if (predicted) {
                const u32 advanced = clock.prediction_steps();
                clock.logical -= (steps - advanced) * FrameClock::kStep;
                out += std::to_string(advanced);
            } else if (sampling) {
                switch (clock.input_timing()) {
                case InputTiming::Idle: out += "idle"; break;
                case InputTiming::Regular: out += "regular"; break;
                case InputTiming::HighRefresh: out += "fast"; break;
                case InputTiming::CatchUp: out += "catch-up"; break;
                }
            } else out += std::to_string(steps);
            if (a + 1 < argc) out += ",";
        }
        std::printf("%s\n", out.c_str());
        return 0;
    }
    if (command == "input-edges") {
        // 0x405580：held 序列 → 每帧 "pressed repeat released"
        InputState in;
        for (int a = 2; a < argc; ++a) {
            in.held = u32(std::strtoul(argv[a], nullptr, 0));
            in.commit();
            std::printf("%x %x %x\n", in.pressed, in.repeat, in.released);
        }
        return 0;
    }
    if (command == "score-add" && argc == 7) {
        GameGlobals g;
        g.difficulty = std::atoi(argv[2]);
        g.score = std::atoi(argv[3]);
        g.extend_index = std::atoi(argv[4]);
        g.lives = std::atoi(argv[5]);
        const int extends = g.add_score(std::atoi(argv[6]));
        std::printf("%d %d %d %d\n", g.score, g.extend_index, g.lives, extends);
        return 0;
    }
    if (command == "score-tool" && argc >= 6) {
        // tools/oracle/score-oracle.py 同口径：RNG 种子 0 → 0x4497e0（argv[2] 为 '-' 则无文件）→ 镜像；
        // 按 OFF:HEX（相对成绩对象基址）改镜像 → 0x449a00 写出 → 写盘后镜像
        auto write_bytes = [](const char* path, const void* p, size_t n) {
            FILE* f = std::fopen(path, "wb");
            if (f == nullptr) return false;
            std::fwrite(p, 1, n, f);
            std::fclose(f);
            return true;
        };
        constexpr size_t kImage = sizeof(ScoreBlock) * ScoreFile::kShots + sizeof(ScoreStats);
        auto scores = std::make_unique<ScoreFile>();
        Rng rng;
        for (u16& n : scores->stats.noise) n = rng.next16();
        if (std::strcmp(argv[2], "-") != 0) {
            std::vector<u8> bytes;
            if (!read_file(argv[2], bytes)) return fail("cannot read score file");
            scores->load_image(bytes.data(), u32(bytes.size()));
        }
        u8* image = reinterpret_cast<u8*>(scores->blocks);
        if (!write_bytes(argv[3], image, kImage)) return fail("cannot write image");
        for (int a = 6; a < argc; ++a) {
            if (std::strcmp(argv[a], "unlock-all") == 0) {
                scores->unlock_all();
                continue;
            }
            const char* colon = std::strchr(argv[a], ':');
            if (colon == nullptr) return fail("bad poke");
            const size_t off = std::strtoul(argv[a], nullptr, 16);
            const std::string hex(colon + 1);
            if (off < 8 || off - 8 + hex.size() / 2 > kImage) return fail("poke out of range");
            for (size_t i = 0; i + 1 < hex.size(); i += 2)
                image[off - 8 + i / 2] = u8(std::strtoul(hex.substr(i, 2).c_str(), nullptr, 16));
        }
        const std::vector<u8> saved = scores->save_image();
        if (!write_bytes(argv[4], saved.data(), saved.size())) return fail("cannot write saved");
        if (!write_bytes(argv[5], image, kImage)) return fail("cannot write image");
        std::printf("rng_seed=%u saved=%zu\n", rng.seed, saved.size());
        return 0;
    }
    std::vector<u8> dat;
    if (argc < 3 || !read_file(argv[2], dat)) return fail("cannot read archive");
    Archive archive;
    if (!archive.open(dat.data(), u32(dat.size()))) return fail(archive.error.c_str());
    if (command == "music-script" && argc >= 4) {
        // 乐曲命令队列（tools/oracle/music-oracle.py 同口径）：ops 逐条执行，假串流器记录每次调用
        struct LogOutput final : MusicOutput {
            const MusicManager* music = nullptr;
            i32 index(const BgmEntry& e) const { return music->find_track(e.name); }
            void stop(bool close_file) override { std::printf("stop %d\n", close_file ? 1 : 0); }
            void open(const BgmEntry& e) override { std::printf("open %d\n", index(e)); }
            void seek(const BgmEntry& e, u32 offset) override { std::printf("seek %d %u\n", index(e), offset); }
            void play(bool looped, u32 offset) override { std::printf("fill %u\nplay 0 %d %u\n", offset, looped ? 1 : 0, offset); }
            void start() override { std::printf("start\n"); }
            void pause() override { std::printf("pause\n"); }
            void resume() override { std::printf("resume\n"); }
            void halt() override { std::printf("halt\n"); }
            void fade(i32 frames) override { std::printf("fade %d\n", frames); }
            void set_volume(i32 v) override { std::printf("volume %d\n", v); }
            void switch_loop(const BgmEntry& e) override { std::printf("loop %d\n", index(e)); }
            double position_seconds() override { return 0.0; }
            void restart_at(double) override {}
        } out;
        MusicManager music;
        std::vector<u8> fmt;
        if (!archive.read("thbgm.fmt", fmt)) return fail(archive.error.c_str());
        if (!music.load_table(fmt.data(), fmt.size())) return fail("thbgm.fmt empty");
        out.music = &music;
        music.output = &out;
        for (int a = 4; a < argc; ++a)
            if (std::strcmp(argv[a], "disabled") == 0) music.enabled = false;
        std::string ops = argv[3];
        size_t at = 0;
        while (at <= ops.size()) {
            const size_t end = std::min(ops.find(',', at), ops.size());
            const std::string op = ops.substr(at, end - at);
            at = end + 1;
            if (op.empty()) continue;
            const char kind = op[0];
            if (kind == 'q') {
                // q:<kind>:<track>:<name>
                const size_t c1 = op.find(':', 2), c2 = c1 == std::string::npos ? c1 : op.find(':', c1 + 1);
                if (c1 == std::string::npos || c2 == std::string::npos) return fail("bad q op");
                music.enqueue(std::atoi(op.c_str() + 2), std::atoi(op.c_str() + c1 + 1), op.c_str() + c2 + 1);
            } else if (kind == 'P') {
                std::printf("ret %d\n", music.step());
            } else if (kind == 'D') {
                for (int k = 0; k < 64; ++k) {
                    const i32 ret = music.step();
                    std::printf("ret %d\n", ret);
                    if (ret == 0) break;
                }
            } else if (kind == 'F') {
                // 串流器刷新锁（+0x9c）在端口的单线程里恒为 0：无操作
            } else if (kind == 'T') {
                music.tick_fade();
            } else if (kind == 'c') {
                std::printf("current %s\n", music.current.empty() ? "-" : music.current.c_str());
            } else return fail("unknown music op");
            std::printf("-- %s\n", op.c_str());
        }
        return 0;
    }
    if (command == "archive-list") {
        std::vector<u8> bytes;
        for (u32 i = 0; i < archive.entries.size(); ++i) {
            if (!archive.read(i, bytes)) return fail(archive.error.c_str());
            std::printf("%s %zu %016llx\n", archive.entries[i].name.c_str(), bytes.size(), (unsigned long long)fnv1a64(bytes.data(), bytes.size()));
        }
        return 0;
    }
    if (command == "archive-extract" && argc >= 5) {
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        FILE* f = std::fopen(argv[4], "wb");
        if (!f) return fail("cannot write output");
        std::fwrite(bytes.data(), 1, bytes.size(), f);
        std::fclose(f);
        return 0;
    }
    if (command == "std" && argc >= 4) {
        // STD 解析（0x40ac30）：头 / 对象 / 四边形 / 实例 / 脚本
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        StdFile std_file;
        if (!std_file.parse(bytes.data(), u32(bytes.size()))) return fail(std_file.error.c_str());
        std::printf("anm=%s faces=%d objects=%zu instances=%zu script=%zu\n", std_file.anm_name.c_str(), std_file.face_vm_count,
                    std_file.objects.size(), std_file.instances.size(), std_file.script.size());
        for (const StdObject& o : std_file.objects) {
            std::printf("object %u layer=%u pos=%.6g,%.6g,%.6g size=%.6g,%.6g,%.6g quads=%zu\n", o.id, o.layer,
                        o.pos.x, o.pos.y, o.pos.z, o.size.x, o.size.y, o.size.z, o.quads.size());
            for (const StdQuad& q : o.quads)
                std::printf("  quad type=%d script=%d pos=%.6g,%.6g,%.6g wh=%.6g,%.6g\n", q.type, q.anm_script, q.pos.x, q.pos.y, q.pos.z, q.width, q.height);
        }
        for (const StdInstance& i : std_file.instances)
            std::printf("instance %u flags=%u pos=%.6g,%.6g,%.6g\n", i.object, i.flags, i.pos.x, i.pos.y, i.pos.z);
        for (const StdInstruction& ins : std_file.script) {
            std::printf("ins @%u t=%d op=%d", ins.offset, ins.time, ins.opcode);
            for (int n = 0; n < (ins.size - 8) / 4; ++n) std::printf(" %d/%.6g", ins.arg_i(n), ins.arg_f(n));
            std::printf("\n");
        }
        return 0;
    }
    if ((command == "stage-run" || command == "stage-digest") && argc >= 5) {
        // stage-digest：同一状态流按 tools/oracle/stage-oracle.py 的规范字节序列做 FNV-1a 64，供 golden 对照
        const bool digest_only = command == "stage-digest";
        // StageManager 单独驱动（0x409db0 → 0x40add0 → 每帧 0x409e50），逐帧导出相机/脚本/雾/面 VM/层精灵 VM，
        // 与 tools/oracle/stage-oracle.py（Unicorn 直跑原版）对照
        const int stage = std::atoi(argv[3]);
        const int frames = std::atoi(argv[4]);
        const StageEntry& entry = stage_entry(stage);
        std::vector<u8> std_bytes;
        if (!archive.read(entry.std_name, std_bytes)) return fail(archive.error.c_str());
        StageManager st;
        if (!st.load(std_bytes.data(), u32(std_bytes.size()), stage)) return fail(st.error.c_str());
        std::vector<u8> anm_bytes;
        if (!archive.read(st.std.anm_name.c_str(), anm_bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(anm_bytes.data(), u32(anm_bytes.size()), st.std.anm_name.c_str())) return fail(anm.error.c_str());
        // 原版启动时 text.anm 已在槽 0：全零层精灵 VM（file_slot 0 / script 0）每帧会推进它的脚本 0
        std::vector<u8> text_bytes;
        AnmResource text;
        if (!archive.read("text.anm", text_bytes) || !text.parse(text_bytes.data(), u32(text_bytes.size()), "text.anm")) return fail("cannot load text.anm");
        AnmManager manager;
        manager.load(0, text);
        st.anm = manager.load(3 + (stage & 1), anm);
        if (st.anm == nullptr) return fail("stage anm load failed");
        st.start(manager);
        constexpr size_t kSnapshotBytes = 0x568;
        auto hex_vm = [&](const AnmVm& vm) {
            const u8* raw = reinterpret_cast<const u8*>(&vm);
            for (size_t i = 0; i < kSnapshotBytes; ++i) std::printf("%02x", raw[i]);
        };
        auto f3 = [&](const Vec3& v) { std::printf("[%u,%u,%u]", bits(v.x), bits(v.y), bits(v.z)); };
        // 规范字节流（小端 u32）：frame, timer.current, timer.current_f, ins, rocking_mode, rocking_timer, stage_frame,
        // flags, bg, cam[19]（pos facing up facing_norm pos_offset facing_offset fov）, fog[7], layer_ids[8], radius_sq,
        // 然后面 VM × 0x568 字节、层精灵 VM 8 × 0x568 字节
        u64 digest = 0xcbf29ce484222325ull;
        auto feed = [&](const u8* p, size_t n) { for (size_t i = 0; i < n; ++i) { digest ^= p[i]; digest *= 0x100000001b3ull; } };
        auto feed_u32 = [&](u32 v) { u8 b[4] = {u8(v), u8(v >> 8), u8(v >> 16), u8(v >> 24)}; feed(b, 4); };
        if (!digest_only) std::printf("{\"stage\":%d,\"std\":\"%s\",\"anm\":\"%s\",\"frames\":[", stage, entry.std_name, st.std.anm_name.c_str());
        for (int f = 0; f < frames; ++f) {
            st.update(manager, 1.0f);
            const StageCamera& c = st.camera;
            const i32 ins_offset = (st.ins_index >= 0 && size_t(st.ins_index) < st.std.script.size()) ? i32(st.std.script[size_t(st.ins_index)].offset) : -1;
            const u32 cam[19] = {bits(c.pos.x), bits(c.pos.y), bits(c.pos.z), bits(c.facing.x), bits(c.facing.y), bits(c.facing.z),
                                 bits(c.up.x), bits(c.up.y), bits(c.up.z), bits(c.facing_norm.x), bits(c.facing_norm.y), bits(c.facing_norm.z),
                                 bits(c.pos_offset.x), bits(c.pos_offset.y), bits(c.pos_offset.z),
                                 bits(c.facing_offset.x), bits(c.facing_offset.y), bits(c.facing_offset.z), bits(c.fov)};
            const u32 fog[7] = {bits(c.fog.near_), bits(c.fog.far_), bits(c.fog.c[0]), bits(c.fog.c[1]), bits(c.fog.c[2]), bits(c.fog.c[3]), c.fog.color};
            const u32 head[9] = {u32(f + 1), u32(st.timer.current), bits(st.timer.current_f), u32(ins_offset), u32(st.rocking_mode),
                                 u32(st.rocking_timer.current), u32(st.frame), st.flags, st.bg_color};
            for (u32 v : head) feed_u32(v);
            for (u32 v : cam) feed_u32(v);
            for (u32 v : fog) feed_u32(v);
            for (int i = 0; i < StageManager::kLayerSprites; ++i) feed_u32(u32(st.layer_ids[i]));
            feed_u32(bits(st.cull_distance_sq));
            for (const AnmVm& vm : st.face_vms) feed(reinterpret_cast<const u8*>(&vm), kSnapshotBytes);
            for (const AnmVm& vm : st.layer_vms) feed(reinterpret_cast<const u8*>(&vm), kSnapshotBytes);
            if (digest_only) continue;
            std::printf("%s{\"frame\":%d,\"timer\":[%d,%u],\"ins\":%d,\"rocking\":[%d,%d],\"stage_frame\":%d,\"flags\":%u,\"bg\":%u,",
                        f == 0 ? "" : ",", f + 1, st.timer.current, bits(st.timer.current_f), ins_offset, st.rocking_mode, st.rocking_timer.current,
                        st.frame, st.flags, st.bg_color);
            std::printf("\"cam\":{\"pos\":"); f3(c.pos);
            std::printf(",\"facing\":"); f3(c.facing);
            std::printf(",\"up\":"); f3(c.up);
            std::printf(",\"facing_norm\":"); f3(c.facing_norm);
            std::printf(",\"pos_offset\":"); f3(c.pos_offset);
            std::printf(",\"facing_offset\":"); f3(c.facing_offset);
            std::printf(",\"fov\":%u},", bits(c.fov));
            std::printf("\"fog\":[%u,%u,%u,%u,%u,%u,%u],", fog[0], fog[1], fog[2], fog[3], fog[4], fog[5], fog[6]);
            std::printf("\"layer_ids\":[");
            for (int i = 0; i < StageManager::kLayerSprites; ++i) std::printf("%s%d", i ? "," : "", st.layer_ids[i]);
            std::printf("],\"radius_sq\":%u,\"faces\":[", bits(st.cull_distance_sq));
            for (size_t i = 0; i < st.face_vms.size(); ++i) { std::printf("%s\"", i ? "," : ""); hex_vm(st.face_vms[i]); std::printf("\""); }
            std::printf("],\"layers\":[");
            for (int i = 0; i < StageManager::kLayerSprites; ++i) { std::printf("%s\"", i ? "," : ""); hex_vm(st.layer_vms[i]); std::printf("\""); }
            std::printf("]}");
        }
        if (digest_only) std::printf("stage=%d frames=%d faces=%zu digest=%016llx\n", stage, frames, st.face_vms.size(), (unsigned long long)digest);
        else std::printf("]}\n");
        return 0;
    }
    if (command == "anm" && argc >= 4) {
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        for (const auto& e : anm.entries) {
            std::printf("%s %u %u %u %zu %zu", e.name.c_str(), e.width, e.height, e.format, e.sprites.size(), e.scripts.size());
            if (e.texture.present())
                std::printf(" thtx:%u:%ux%u:%016llx", e.texture.format, e.texture.width, e.texture.height,
                            (unsigned long long)fnv1a64(e.texture.bgra.data(), e.texture.bgra.size()));
            else std::printf(" thtx:none");
            std::printf("\n");
            for (const auto& s : e.scripts) {
                u32 instructions = 0, sentinel = 0;
                for (const auto& ins : s.instructions) { ++instructions; if (ins.type == 0xffff) ++sentinel; }
                std::printf("  script %d @%u bytes=%zu ins=%u sentinel=%u\n", s.id, s.offset, s.bytes.size(), instructions, sentinel);
            }
        }
        return 0;
    }
    if (command == "anm-script" && argc >= 5) {
        // 反汇编一个 ANM 脚本：每行 time type mask | 参数（十六进制 / i32 / f32）
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        const int want = std::atoi(argv[4]);
        for (const auto& e : anm.entries) {
            for (const auto& s : e.scripts) {
                if (s.id != want) continue;
                std::printf("%s script %d\n", e.name.c_str(), s.id);
                for (const auto& ins : s.instructions) {
                    std::printf("  +%-5u t=%-5d op=%-4u mask=%04x |", ins.offset, ins.time, ins.type, ins.param_mask);
                    for (u32 i = 0; i + 4 <= ins.arg_bytes; i += 4) {
                        u32 v; float fv;
                        std::memcpy(&v, ins.args + i, 4);
                        std::memcpy(&fv, ins.args + i, 4);
                        std::printf(" %08x(%d/%g)", v, i32(v), fv);
                    }
                    std::printf("\n");
                }
            }
        }
        return 0;
    }
    if (command == "anm-run" && argc >= 6) {
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        const int frames = std::atoi(argv[5]);
        const int layer = argc >= 7 ? std::atoi(argv[6]) : 0;
        // 原版启动时 AsciiManager（0x407cb0）先把 ascii.anm 装入槽 2；ins_300 负下标回退到它的 0x102 号精灵
        std::vector<u8> ascii_bytes;
        AnmResource ascii;
        if (!archive.read("ascii.anm", ascii_bytes) || !ascii.parse(ascii_bytes.data(), u32(ascii_bytes.size()), "ascii.anm"))
            return fail("cannot load ascii.anm");
        // 脚本选择："all" / "3" / "0-20,40"（与 anm-oracle.py 同语法）
        std::vector<int> scripts;
        {
            const std::string spec = argv[4];
            if (spec == "all") {
                for (int i = 0; i < int(anm.total_scripts); ++i) scripts.push_back(i);
            } else {
                size_t pos = 0;
                while (pos < spec.size()) {
                    size_t comma = spec.find(',', pos);
                    if (comma == std::string::npos) comma = spec.size();
                    const std::string part = spec.substr(pos, comma - pos);
                    const size_t dash = part.find('-');
                    if (dash == std::string::npos) scripts.push_back(std::atoi(part.c_str()));
                    else for (int i = std::atoi(part.substr(0, dash).c_str()); i <= std::atoi(part.substr(dash + 1).c_str()); ++i) scripts.push_back(i);
                    pos = comma + 1;
                }
            }
        }
        // 原版快照只含 0x568 之前的纯数据区（之后为链表指针，宿主地址无意义）
        constexpr size_t kSnapshotBytes = 0x568;
        std::printf("{\"anm\":\"%s\",\"layer\":%d,\"frames\":%d,\"runs\":[", argv[3], layer, frames);
        bool first_run = true;
        for (const int script : scripts) {
            // 每个脚本都从同一装载完成状态开始（oracle 以内存检查点实现；这里重建管理器）
            AnmManager manager;
            manager.load(AnmManager::kAsciiSlot, ascii);
            AnmFile* file = manager.load(0, anm);
            if (file == nullptr || script < 0 || size_t(script) >= file->scripts.size()) return fail("script out of range");
            const u32 spawned = manager.spawn(*file, script, layer);
            auto snapshot = [&](int frame) {
                std::printf("%s{\"frame\":%d,\"vms\":[", frame == 0 ? "" : ",", frame);
                bool first = true;
                for (const AnmListNode* n = manager.world_head(); n != nullptr; n = n->next) {
                    const AnmVm& vm = *n->owner;
                    std::printf("%s{\"id\":%u,\"script\":%d,\"bytes\":\"", first ? "" : ",", vm.id, vm.script_index);
                    const u8* raw = reinterpret_cast<const u8*>(&vm);
                    for (size_t i = 0; i < kSnapshotBytes; ++i) std::printf("%02x", raw[i]);
                    std::printf("\"}");
                    first = false;
                }
                // 世界表推进（0x46e340）只重建层 0..0x23；UI 层 0x24..0x2a 由 tick_ui 维护，不在此口径内
                std::printf("],\"layers\":[");
                for (int l = 0; l < AnmManager::kWorldLayerCount; ++l) {
                    std::printf("%s[", l == 0 ? "" : ",");
                    bool first_id = true;
                    for (const AnmVm* vm = manager.layer_chain(l); vm != nullptr; vm = vm->layer_next) {
                        std::printf("%s%u", first_id ? "" : ",", vm->id);
                        first_id = false;
                    }
                    std::printf("]");
                }
                std::printf("]}");
            };
            std::printf("%s{\"script\":%d,\"spawnedId\":%u,\"frames\":[", first_run ? "" : ",", script, spawned);
            first_run = false;
            snapshot(0);
            for (int f = 1; f <= frames; ++f) {
                manager.tick_world();
                snapshot(f);
            }
            std::printf("]}");
        }
        std::printf("]}\n");
        return 0;
    }
    if (command == "anm-draw" && argc >= 6) {
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        std::vector<u8> ascii_bytes;
        AnmResource ascii;
        if (!archive.read("ascii.anm", ascii_bytes) || !ascii.parse(ascii_bytes.data(), u32(ascii_bytes.size()), "ascii.anm"))
            return fail("cannot load ascii.anm");
        const int script = std::atoi(argv[4]);
        const int frames = std::atoi(argv[5]);
        const int layer = argc >= 7 ? std::atoi(argv[6]) : -1;
        AnmManager manager;
        manager.load(AnmManager::kAsciiSlot, ascii);
        AnmFile* file = manager.load(0, anm);
        if (file == nullptr || script < 0 || size_t(script) >= file->scripts.size()) return fail("script out of range");
        manager.spawn(*file, script, layer);
        // 每帧 tick 后以 UI 相机把全部层（0x46e750 0..0x2a）画进录制设备，按四边形打印
        AnmGeometry geometry;
        AnmRenderer renderer(manager, geometry);
        RecordingDevice device;
        renderer.device = &device;
        Camera ui;
        ui.viewport = {0, 0, 640, 480};
        ui.kind = Camera::kUi;
        ui.reset_to_viewport_center();
        for (int f = 0; f <= frames; ++f) {
            manager.tick_world();  // spawn 后每次 tick 建/刷新 layer 链（与 Application::step 同序）
            device.begin_frame();
            renderer.reset_state_cache();   // 0x43d140 每帧清状态缓存（纹理键等），否则上一帧的键会跳过绑定
            renderer.use_camera(ui);
            renderer.begin_frame();
            for (int l = 0; l < AnmManager::kLayerCount; ++l) renderer.draw_layer(l);
            renderer.end_frame();
            for (const RecordingDevice::QuadSummary& q : device.quads()) {
                std::printf("%d ", f);
                RecordingDevice::print_quad(q);
            }
        }
        return 0;
    }
    if (command == "anm-bench" && argc >= 6) {
        // anm-bench <th16.dat> <name.anm> <script> <frames> [layer]：只推进不输出快照，末尾给 VM 数与世界链表全部 VM 的 fnv1a64
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        std::vector<u8> ascii_bytes;
        AnmResource ascii;
        if (!archive.read("ascii.anm", ascii_bytes) || !ascii.parse(ascii_bytes.data(), u32(ascii_bytes.size()), "ascii.anm"))
            return fail("cannot load ascii.anm");
        const int script = std::atoi(argv[4]);
        const int frames = std::atoi(argv[5]);
        const int layer = argc >= 7 ? std::atoi(argv[6]) : 0;
        AnmManager manager;
        manager.load(AnmManager::kAsciiSlot, ascii);
        AnmFile* file = manager.load(0, anm);
        if (file == nullptr || script < 0 || size_t(script) >= file->scripts.size()) return fail("script out of range");
        manager.spawn(*file, script, layer);
        for (int f = 0; f < frames; ++f) manager.tick_world();
        u64 digest = 0xcbf29ce484222325ull;
        u32 count = 0;
        for (const AnmListNode* n = manager.world_head(); n != nullptr; n = n->next) {
            const u8* raw = reinterpret_cast<const u8*>(n->owner);
            for (size_t i = 0; i < 0x568; ++i) { digest ^= raw[i]; digest *= 0x100000001b3ull; }
            ++count;
        }
        std::printf("%d %u %016llx\n", frames, count, (unsigned long long)digest);
        return 0;
    }
    if (command == "anm-texture" && argc >= 6) {
        // anm-texture <th16.dat> <name.anm> <entry-index> <out.bgra>：解码后的 BGRA8 像素（与 thanm -x 的 PNG 对照）
        std::vector<u8> bytes;
        if (!archive.read(argv[3], bytes)) return fail(archive.error.c_str());
        AnmResource anm;
        if (!anm.parse(bytes.data(), u32(bytes.size()), argv[3])) return fail(anm.error.c_str());
        const size_t index = size_t(std::atoi(argv[4]));
        if (index >= anm.entries.size() || !anm.entries[index].texture.present()) return fail("entry has no texture");
        const AnmTexture& t = anm.entries[index].texture;
        FILE* f = std::fopen(argv[5], "wb");
        if (!f) return fail("cannot write output");
        std::fwrite(t.bgra.data(), 1, t.bgra.size(), f);
        std::fclose(f);
        std::printf("%u %u %u %u %u\n", t.format, t.width, t.height, anm.entries[index].x, anm.entries[index].y);
        return 0;
    }
    if (command == "coop-playback" && argc == 4) {
        GameSession::CoopStart start;
        start.count = 2;
        start.seed = 12345;
        start.difficulty = 0;
        start.challenge = true;
        start.shot[1] = 3;
        start.season[1] = 2;
        const ReplayArchive::Build build{1, 2, 3, 4};
        constexpr u32 first_spell_end = 14251;
        constexpr u32 target = first_spell_end + 51;
        {
            GameSession source;
            source.save_directory = argv[3];
            ReplayArchive archive;
            if (!archive.begin(source, start, 0, build)) return fail("record replay");
            Netplay::InputReplay::Frame inputs{};
            inputs[0].buttons = inputs[1].buttons = InputState::kShot | InputState::kSlow | InputState::kSkip;
            for (u32 i = 0; i <= target; ++i)
                if (!archive.append(i, 1, inputs)) return fail("record replay input");
            archive.mark_playable({0, true});
            if (!archive.save(1, "test")) return fail("save replay");
        }
        std::vector<u8> bytes;
        if (!read_file((std::string(argv[3]) + "/replay/th16mp_01.rpy").c_str(), bytes)) return fail("read replay");
        for (bool seeking : {false, true}) {
            Room room;
            GameSession session;
            RecordingDevice device;
            session.attach_device(&device);
            session.on_loaded = [](AnmResource&) { return true; };
            if (!room.load_replay(bytes.data(), bytes.size(), build.data(), 1) ||
                !session.open(dat.data(), u32(dat.size())) || !session.start_coop(room.start, false, !room.playing()))
                return fail("open replay");
            if (session.resource(stage_entry(2).logo_anm)) return fail("loaded stage 2 before playback");
            bool saw_dialogue = false;
            for (u32 frame = 1; frame <= target; ++frame) {
                device.begin_frame();
                if (!room.step(session, seeking && frame < target)) return fail("play replay");
                if (session.game.gui.dialogue) {
                    saw_dialogue = true;
                    if (FrameState::can_predict(session) || room.pipeline_dialogue(session))
                        return fail("live input during replay dialogue");
                }
            }
            if (!saw_dialogue || !FrameState::can_predict(session)) return fail("resume after dialogue");
            const auto& spell = session.spellcard;
            if (room.frame() != target || !session.game.gui.notice_label_active || device.ops.empty() ||
                spell.timed_frames <= 0 || Spellcard::spell_time_invalid(spell.time_record)) return fail("spell timing");
            std::printf("%d %d %d %u %u %s %s\n", spell.timed_frames, spell.time_record, session.globals.score,
                        session.animations.game_rng.seed, session.animations.visual_rng.seed, session.music.current.c_str(),
                        digest_frame(device.ops).v.c_str());
        }
        return 0;
    }
    const bool rollback_test = command == "coop-rollback";
    if ((command == "coop-session" || rollback_test) && argc == 5) {
        GameSession session;
        if (!session.open(dat.data(), u32(dat.size()))) return fail(session.failure.c_str());
        GameSession::CoopStart start;
        start.count = std::atoi(argv[3]);
        start.seed = 12345;
        start.shot[1] = 3;
        start.shot[2] = 1;
        start.season[1] = 2;
        start.season[2] = 3;
        start.challenge = rollback_test;
        start.private_season_items = start.count == 3;
        start.keep_bullets_on_miss = rollback_test && start.count == 3;
        const int viewer = start.count - 1;
        session.game.gui.viewer = viewer;
        session.save_directory = argv[4];
        int votes = 0;
        session.request_restart = [&] { ++votes; };
        ReplayArchive archive;
        const ReplayArchive::Build build{1, 2, 3, 4};
        if (!archive.begin(session, start, viewer, build) || !session.start_coop(start)) return fail("coop recording");
        Netplay::InputReplay::Frame inputs{};
        if (rollback_test) {
            for (int seat = 0; seat < start.count; ++seat) {
                inputs[seat].buttons = InputState::kBomb;
                session.coop_input[seat].held = InputState::kBomb;
            }
            auto& globals = session.globals;
            auto& game = session.game;
            if (FrameState::can_predict(session)) return fail("predict loading");
            for (u32 frame = 0; frame < 125; ++frame) {
                if (!archive.append(frame, 1, inputs) || !session.logic_step()) return fail("challenge stage");
                archive.mark_playable(archive.result());
            }
            if (!FrameState::can_predict(session) || !archive.autosave()) return fail("challenge autosave");
            std::vector<u8> bytes;
            ReplayArchive saved;
            if (!read_file((session.save_directory + "/replay/th16mp_01.rpy").c_str(), bytes) ||
                !saved.load(bytes.data(), bytes.size(), build) || !saved.metadata().start.challenge ||
                saved.metadata().start.private_season_items != start.private_season_items ||
                saved.metadata().start.keep_bullets_on_miss != start.keep_bullets_on_miss)
                return fail("challenge replay rules");

            const auto frame = globals.game_frame;
            const auto lives = globals.stock(viewer).lives;
            const auto seed = session.animations.game_rng.seed;
            globals.season_gauge = globals.season_threshold[1];
            FrameState history;
            auto check_items = [&] {
                int slot = game.items->next_active(0);
                for (const auto& item : game.items->items) {
                    const auto mask = game.items->season_slots[item.index / 32];
                    if (bool(mask & (1u << (item.index % 32))) != (item.state && item.type == kItemSeason)) return false;
                    if (!item.state) continue;
                    if (slot != item.index) return false;
                    slot = game.items->next_active(slot + 1);
                }
                return slot == ItemManager::kSlots;
            };
            if (!game.items->spawn(kItemSeason, {100, 80, 0}, 0, 0, 0) || !check_items())
                return fail("initial item slots");
            const auto slots = game.items->occupied;
            if (start.count == 3) {
                // 三个解放圈依次重叠，每颗弹只归首个覆盖它的座位。第四颗处在圈内但免疫。
                auto& bullets = *game.bullets;
                auto& items = *game.items;
                const auto canceled = bullets.total_canceled;
                std::array<Item*, 7> order{items.point_free};
                for (size_t i = 1; i < order.size(); ++i) order[i] = order[i - 1]->next;
                if (!history.begin(session, 0)) return fail("release checkpoint");
                EtShooter pattern;
                pattern.aim_mode = 1;
                pattern.speed1 = 0;
                pattern.flags = 0;
                for (float x : {-120.f, -40.f, 40.f, 60.f}) {
                    pattern.pos = {x, 200, 0};
                    if (bullets.spawn_single(pattern, 0, 0, 0) != 0) return fail("release target");
                }
                bullets.active_head->cancel_immunity = 1;
                bullets.batch_releases(true);
                const float centers[] = {-120, -80, 0};
                for (int seat = 0; seat < 3; ++seat) {
                    PilotScope scope(globals, seat);
                    auto* release = game.pilot_bombs(seat).release();
                    release->active = 1;
                    release->release_level = seat + 1;
                    bullets.cancel_radius({centers[seat], 200, 0}, seat == 2 ? 70.f : 50.f, 4, true);
                    if (order[2 * seat]->type != kItemSeason || order[2 * seat]->recipient != seat ||
                        order[2 * seat + 1]->type != kItemSeasonValue0 + seat ||
                        items.point_free != order[2 * seat + 2]) return fail("release item owner and order");
                }
                bullets.batch_releases(false);
                if (bullets.total_canceled != canceled + 3 || !check_items() || !history.end(session) ||
                    !history.restore(session, 0) || bullets.total_canceled != canceled || items.point_free != order[0] ||
                    items.occupied != slots || session.animations.game_rng.seed != seed) return fail("release rollback");
            }
            const auto* normal = game.items->normal_free;
            const auto& indicator = game.items->indicators[normal->index];
            std::array<u8, sizeof(AnmVm)> saved_indicator;
            std::memcpy(saved_indicator.data(), &indicator, sizeof indicator);
            for (u32 f = 0; f < FrameState::limit; ++f) {
                if (!history.begin(session, f)) return fail("snapshot");
                if (!f) {
                    if (!game.items->spawn(kItemBomb, game.pilot(0).pos, 0, 0, 0) ||
                        !game.items->spawn(kItemSeason, {-100, 80, 0}, 0, 0, 0) || !check_items())
                        return fail("predicted item slots");
                    game.pilot(viewer).hit(session.animations, session.effects.effect_anm);
                    session.coop_input[0].held = InputState::kRelease;
                }
                if (!session.logic_step() || !history.end(session) || !check_items()) return fail("prediction");
            }
            if (globals.stock(viewer).misses != 1 || globals.stock(viewer).lives != lives ||
                globals.season_gauge || !game.pilot_bombs(0).release_active()) return fail("predicted miss and release");
            if (!history.restore(session, 0) || globals.game_frame != frame || globals.stock(viewer).misses ||
                game.pilot(viewer).state != Player::kNormal || globals.season_gauge != globals.season_threshold[1] ||
                game.pilot_bombs(0).release_active() || session.animations.game_rng.seed != seed)
                return fail("restore miss and release");
            if (!check_items() || game.items->occupied != slots || game.items->normal_free != normal ||
                std::memcmp(saved_indicator.data(), &indicator, sizeof indicator)) return fail("restore item slots");
            if (!history.begin(session, 0) || !session.logic_step() || !history.end(session)) return fail("resimulate");
            history.confirm(0);
            if (history.restore(session, 0)) return fail("rewind confirmed frame");

            EtShooter shooter;
            shooter.pos = {0, 200, 0};
            shooter.speed1 = 0;
            shooter.aim_mode = 1;
            shooter.flags = 0;
            game.bullets->shoot(shooter);
            auto* bullet = game.bullets->active_head;
            if (!bullet || (bullet->extra_vm_flags & 1u)) return fail("initial bullet");
            // 换型会重置两个 VM，包括当前没有启用的附加 VM。回退后逐字节核对整弹。
            bullet->vm_extra.int_vars[3] = 42;
            bullet->ex[0].type = kExChangeType;
            bullet->ex[0].a = 1;
            auto& vm = bullet->vm_main;
            anm_begin_scalar_interp(vm.activate(vm.alpha_interp), 2, 0, 200, 100);
            std::array<u8, sizeof(Bullet)> original;
            std::memcpy(original.data(), bullet, original.size());
            if (!history.begin(session, 1) || !session.logic_step() || !history.end(session) ||
                bullet->type != 1 || bullet->vm_extra.int_vars[3] == 42 ||
                !history.restore(session, 1) || std::memcmp(original.data(), bullet, original.size()))
                return fail("rollback bullet appearance");
            if (session.animations.run(vm) || vm.color[3] != 150 || !(vm.active_interps & vm.alpha_interp.bit) ||
                session.animations.run(vm) || vm.color[3] != 100 || (vm.active_interps & vm.alpha_interp.bit))
                return fail("restored bullet interpolation");

            auto& pilot = game.pilot(viewer);
            pilot.state = Player::kEnter;
            pilot.state_timer.set(31);
            if (!session.logic_step() || (bullet->state == 1) != start.keep_bullets_on_miss)
                return fail("challenge respawn bullets");
            if (!game.items->spawn(kItemBomb, pilot.pos, 0, 0, 0) ||
                !game.items->spawn(kItemBombFragment, pilot.pos, 0, 0, 0)) return fail("challenge items");
            for (int i = 0; i < 12; ++i) if (!session.logic_step()) return fail("challenge pickup");
            for (int seat = 0; seat < start.count; ++seat)
                if (globals.stock(seat).bombs || globals.stock(seat).bomb_fragments) return fail("challenge bomb");
            // 六面密集消弹可能用尽动画池。覆盖预测期间溢出、序号绕回和还原后的失效句柄。
            auto& anm = session.animations;
            AnmFile blank;
            blank.slot = -1;
            blank.templates.resize(1);
            blank.templates.front().ins_offset = -1;
            // 池外子实例已在 UI 层入队，父实例本帧由世界链删除。临近实例必须仍能绘制。
            int freed = 0;
            struct Buffer {
                int& count;
                ~Buffer() { ++count; }
            };
            {
                AnmManager manager;
                manager.unlink_released_layers = start.count == 2;
                AnmVm *parent, *left, *right;
                const auto parent_id = manager.spawn(blank, 0, 0, &parent);
                for (u32 i = 1; i < AnmManager::kPoolSize; ++i) manager.spawn(blank, 0, 0);
                manager.spawn_ui(blank, 0, &left);
                auto* child = manager.spawn_ui_child(blank, 0, *parent);
                manager.spawn_ui(blank, 0, &right);
                for (auto* entry : {parent, left, child, right}) entry->own_effect(new Buffer{freed});
                manager.tick_ui();
                const int layer = child->layer;
                const auto child_id = child->id;
                if (left->layer_next != child || child->layer_next != right) return fail("queued overflow child");
                manager.kill(parent_id);
                manager.tick_world();
                if (freed != 2 || manager.find(child_id) || manager.layer_chain(layer) != left || left->layer_next != right)
                    return fail("unlink released overflow child");
            }
            if (freed != 4) return fail("release remaining effect buffers");
            if (!history.begin(session, 1)) return fail("overflow checkpoint");
            for (u32 i = 0; i < AnmManager::kPoolSize; ++i) anm.spawn(blank, 0, 0);
            AnmVm *ui, *front;
            const u32 ui_id = anm.spawn_ui(blank, 0, &ui);
            const u32 id = anm.spawn(blank, 0, 0);
            const u32 front_id = anm.spawn_front(blank, 0, 0, &front);
            if ((id & 0x1fff) != 0x1fff || !anm.find(id) || anm.find(ui_id) != ui || anm.find(front_id) != front)
                return fail("overflow lookup");
            // 池外实例交替销毁，保留同一世界链上的邻居及 UI，回滚后还原被释放的实例。
            const u32 tail_id = anm.spawn(blank, 0, 0);
            auto& survivor = *anm.find(id);
            survivor.activate(survivor.scale_interp).current.x = 2.0f;
            survivor.active_interps = 0;  // 缩放插值已结束，仍需保留结果。
            survivor.texture_matrix[0] = 0.25f;
            survivor.sprite_matrix[5] = 0.5f;
            survivor.texture_matrix_copy[1] = -0.75f;
            front->own_effect(new unsigned(42));
            if (!history.end(session) || !history.begin(session, 2)) return fail("overflow release checkpoint");
            survivor.scale_interp.current.x = 3.0f;
            survivor.activate(survivor.alpha_interp).current = 127;
            survivor.texture_matrix[0] = survivor.sprite_matrix[5] = survivor.texture_matrix_copy[1] = 1.0f;
            // 伤害源按槽序命中，分配从上次下标环回，满池不覆盖原条目。
            for (auto& d : pilot.damage_sources) d.flags = 0;
            pilot.last_damage_index = Player::kDamageSourceCount - 1;
            pilot.timer3.previous = pilot.timer3.current - 1;
            for (int i = 0; i < Player::kDamageSourceCount; ++i) {
                const float x = i == 0 ? -1.0f : i == Player::kDamageSourceCount - 1 ? 1.0f : 64.0f;
                if (pilot.alloc_circle_damage_source({x, 0, 0}, 2, 0, 10, 3) != i + 1)
                    return fail("damage slot order");
                pilot.damage_sources[i].timer.previous = 9;
            }
            if (pilot.alloc_damage_source({}, 0, 1, 99, 1, 1) != Player::kDamageSourceCount)
                return fail("full damage pool");
            Vec3 hit{};
            if (pilot.apply_damage_sources(anm, globals, {}, 1, 0, &hit, nullptr, true) != 6 || hit.x != 1)
                return fail("damage slot boundaries");
            pilot.damage_sources[31].flags = 0;
            if (pilot.alloc_damage_source({}, 0, 1, 1, 1, 1) != 32) return fail("damage slot reuse");
            anm.kill(front_id);
            anm.kill(tail_id);
            anm.tick_world();
            if (anm.find(front_id) || anm.find(tail_id) || !anm.find(id) || anm.find(ui_id) != ui)
                return fail("overflow release");
            if (!history.end(session) || !history.restore(session, 2) || anm.find(front_id) != front ||
                !anm.find(tail_id) || !anm.find(id) || anm.find(ui_id) != ui) return fail("overflow release rollback");
            if (!front->vertex_buffer || *static_cast<unsigned*>(front->vertex_buffer) != 42)
                return fail("restored overflow buffer");
            if (survivor.scale_interp.current.x != 2.0f || survivor.alpha_interp.current != 0 ||
                survivor.used_interps != survivor.scale_interp.bit || survivor.active_interps)
                return fail("restored interpolation channels");
            if (survivor.texture_matrix[0] != 0.25f || survivor.sprite_matrix[5] != 0.5f ||
                survivor.texture_matrix_copy[1] != -0.75f) return fail("restored sprite matrices");
            ui->id = front->id = id;
            if (anm.find(id) != front || !history.restore(session, 1) ||
                anm.find(id) || anm.find(ui_id) || anm.find(front_id) || anm.find(tail_id)) return fail("overflow rollback");

            globals.misses = 1;
            if (!session.restart_game(SceneId::Restart, 0) || globals.misses || globals.bombs ||
                globals.private_season_items != start.private_season_items || !globals.challenge ||
                globals.keep_bullets_on_miss != start.keep_bullets_on_miss)
                return fail("challenge restart");
            std::puts("ok");
            return 0;
        }
        for (int seat = 0; seat < start.count; ++seat) {
            auto& sample = inputs[seat];
            sample.buttons = seat == 0 ? InputState::kShot : InputState::kSlow;
            sample.analogMode = Netplay::AnalogMode::DirectTouch;
            sample.unlimited = seat == viewer;
            sample.x = float((seat - 1) * 8192);
            sample.y = 48000;
            session.coop_input[seat] = {sample.buttons, {sample.unlimited ? PlayerTouch::Unlimited :
                PlayerTouch::Limited, i32(sample.x), i32(sample.y)}};
        }
        for (u32 frame = 0; frame < 680; ++frame) {
            if (!archive.append(frame, 1, inputs) || !session.logic_step()) return fail("coop frame");
            archive.mark_playable(archive.result());
            if (frame == 500 && !archive.autosave()) return fail("coop autosave");
        }
        if (!session.save_replay_slot(2, "test") || !archive.autosave()) return fail("coop save");
        std::vector<u8> bytes;
        ReplayArchive decoded;
        if (!read_file((session.save_directory + "/replay/th16mp_02.rpy").c_str(), bytes) ||
            decoded.load(bytes.data(), bytes.size(), {}) || !decoded.load(bytes.data(), bytes.size(), build))
            return fail("coop replay build");
        const auto& meta = decoded.metadata();
        if (decoded.info().frameCount != 680 || decoded.info().config.recordedPlayer != viewer ||
            meta.start.count != start.count || meta.start.seed != start.seed || meta.score != u32(session.globals.score) ||
            std::string(meta.summary.name) != "test    ") return fail("coop replay header");
        for (int seat = 0; seat < start.count; ++seat) {
            const auto& sample = (*decoded.frame(679))[seat];
            if (meta.start.shot[seat] != start.shot[seat] || meta.start.season[seat] != start.season[seat] ||
                sample.buttons != inputs[seat].buttons || sample.x != inputs[seat].x || sample.y != inputs[seat].y ||
                sample.analogMode != inputs[seat].analogMode || sample.unlimited != inputs[seat].unlimited)
                return fail("coop replay seat");
        }
        bytes.back() ^= 1;
        if (decoded.load(bytes.data(), bytes.size(), build)) return fail("coop replay checksum");

        for (auto& input : session.coop_input) input = {};
        auto tap = [&](int seat, u32 key, int frames) {
            session.coop_input[seat].held = key;
            if (!session.logic_step()) return false;
            session.coop_input[seat].held = 0;
            while (--frames > 0) if (!session.logic_step()) return false;
            return true;
        };
        session.globals.continues = 1;
        if (!tap(0, InputState::kEscape, 45) || session.menu.state != GameMenu::MainMenu ||
            !tap(0, InputState::kR, 20) || votes || !tap(viewer, InputState::kR, 20) || votes != 1 ||
            !tap(viewer, InputState::kUp, 12) || session.menu.cursor.index != GameMenu::Restart ||
            !tap(viewer, InputState::kShot, 20) || votes != 2 || session.menu.state != GameMenu::MainMenu)
            return fail("coop restart vote");
        if (!tap(viewer, InputState::kEscape, 30)) return fail("coop resume");
        session.globals.scene_request = i32(SceneId::Ending);
        if (!tap(0, 0, 120) || !session.ending_live || session.ending.msg_name != (viewer == 1 ? "e08.msg" : "e04.msg"))
            return fail("coop ending");
        const auto* pc = session.ending.script_pc;
        if (!tap(0, InputState::kShot, 8) || session.ending.script_pc != pc ||
            !tap(viewer, InputState::kShot, 8) || session.ending.script_pc == pc) return fail("coop ending input");
        std::puts("ok");
        return 0;
    }
    const bool continue_test = command == "coop-continue" && argc == 5;
    if (continue_test || ((command == "coop" || command == "coop-items" || command == "coop-visuals" ||
                           command == "coop-season" || command == "coop-aim") && argc == 4)) {
        GameSession session;
        if (!session.open(dat.data(), u32(dat.size()))) return fail(session.failure.c_str());
        session.run_draw_chains = false;
        GameSession::CoopStart start;
        start.count = std::atoi(argv[3]);
        start.seed = 12345;
        start.shot[1] = 3;
        start.shot[2] = 1;
        start.season[1] = 2;
        start.season[2] = 3;
        if (command == "coop" || command == "coop-items") start.private_season_items = false;
        const int first_out = continue_test ? std::atoi(argv[4]) - 1 : 1;
        if (continue_test) {
            if (first_out < 0 || first_out >= start.count || first_out >= GameGlobals::kMaxPlayers)
                return fail("coop player number");
            start.shot[0] = 1;
            std::swap(start.shot[1], start.shot[first_out]);
            std::swap(start.season[1], start.season[first_out]);
        }
        session.game.gui.viewer = 1;
        if (!session.start_coop(start)) return fail("coop start");
        auto& globals = session.globals;
        auto& game = session.game;
        auto step = [&](int frames) {
            for (int frame = 0; frame < frames; ++frame) if (!session.logic_step()) return false;
            return globals.active_seat == 0;
        };
        if (!step(125)) return fail("coop stage");
        if (command == "coop-season") {
            auto& items = *game.items;
            auto& bullets = *game.bullets;
            const int last = start.count - 1;
            if (!globals.private_season_items) return fail("coop default season ownership");
            auto advance = [&](int frames) {
                for (int i = 0; i < frames; ++i) items.update(1.0f);
            };
            auto drops = [&] {
                std::array<int, GameGlobals::kMaxPlayers> counts{};
                for (const auto& item : items.items) {
                    if (!item.state || item.type != kItemSeason) continue;
                    if (item.recipient < 0 || item.recipient >= start.count) return decltype(counts){-1};
                    ++counts[item.recipient];
                }
                return counts;
            };
            items.reset();
            for (int seat = 0; seat < start.count; ++seat)
                if (!items.spawn(kItemSeason, {float(100 * (seat - 1)), 180, 0}, 0, 0, 0, seat))
                    return fail("season sight fixture");
            advance(10);
            RecordingDevice device;
            session.attach_device(&device);
            session.draw_frame();
            auto draw = [&](int viewer) {
                game.gui.viewer = viewer;
                device.begin_frame();
                items.draw(session.renderer, true);
                session.renderer.flush();
                return device.quads();
            };
            const auto all = draw(-1);
            if (int(all.size()) != start.count) return fail("spectator season items");
            for (int seat = 0; seat < start.count; ++seat) {
                const auto own = draw(seat);
                if (own.size() != 1 || own.front().x[0] != all[last - seat].x[0])
                    return fail("personal season visibility");
            }
            session.attach_device(nullptr);
            game.gui.viewer = last;
            items.reset();
            Item* item = items.spawn(kItemSeason, game.player.pos, 0, 0, 0, last);
            if (!item) return fail("personal season spawn");
            advance(10);
            if (!item->state || globals.season_gauge || item->recipient != last ||
                item->vm.script_index != 0x81 + start.season[last]) return fail("stolen season item");
            auto& owner = globals.stock(last);
            auto& pilot = game.pilot(last);
            const int saved_state = pilot.state;
            pilot.state = Player::kDying;
            advance(3);
            pilot.state = saved_state;
            if (!item->state || item->recipient != last || globals.season_gauge) return fail("personal season respawn");
            item->pos = pilot.pos;
            advance(1);
            if (item->state || owner.season_gauge != start.count) return fail("personal season gain");
            owner.season_gauge = owner.season_gauge_max - 1;
            for (int i = 0; i < 2; ++i) {
                item = items.spawn(kItemSeason, game.pilot(last).pos, 0, 0, 0, last);
                advance(10);
                if (!item || item->state || owner.season_gauge != owner.season_gauge_max || globals.season_gauge)
                    return fail("personal season overflow");
            }
            session.sfx_events.clear();
            globals.season_gauge = globals.season_threshold[1] - 1;
            if (!items.spawn(kItemSeason, game.player.pos, 0, 0, 0, 0)) return fail("remote season spawn");
            advance(10);
            if (globals.season_gauge != globals.season_threshold[1] + start.count - 1 ||
                !session.sfx_events.ids.empty()) return fail("private season feedback");
            const Vec3 center{0, 180, 0};
            for (int seat = 0; seat < start.count; ++seat) {
                PilotScope scope(globals, seat);
                for (int n = 0; n < 4; ++n) bullets.convert_cancel_item(center, 5);
            }
            const auto cancels = drops();
            for (int seat = 0; seat < start.count; ++seat)
                if (cancels[seat] != 2) return fail("individual bomb item intervals");
            items.reset();
            LineLaserArgs line;
            line.origin = {-32, 100, 0};
            line.width = 8;
            line.initial_length = line.target_length = 64;
            auto& lasers = *game.lasers;
            if (!lasers.spawn_line(line)) return fail("season laser fixture");
            for (int seat = last; seat >= 0; --seat) {
                PilotScope scope(globals, seat);
                lasers.cancel_radius(center, 200, 4, true);
            }
            const auto samples = drops();
            if (samples[last] != 4 || items.spawn_count != 4) return fail("duplicate laser cancel items");
            items.reset();
            line.origin = {-120, game.player.pos.y - 12, 0};
            line.initial_length = line.target_length = 240;
            if (!lasers.spawn_line(line)) return fail("laser graze fixture");
            for (int frame = 0; frame < 4; ++frame) lasers.update(1);
            const auto laser_grazes = drops();
            for (int seat = 0; seat < start.count; ++seat)
                if (laser_grazes[seat] != 2) return fail("individual laser grazes");
            items.reset();
            EtShooter pattern;
            pattern.pos = center;
            pattern.aim_mode = 1;
            pattern.speed1 = 0;
            pattern.flags = 0;
            if (bullets.spawn_single(pattern, 0, 0, 0) != 0) return fail("season graze fixture");
            auto& bullet = *bullets.active_head;
            bullet.state = 1;
            bullet.flags = Bullet::kFlagCircle | Bullet::kFlagCollidable;
            bullet.hitbox = {2, 2};
            for (int seat = 0; seat < start.count; ++seat) {
                bullet.pos = game.pilot(seat).pos;
                bullet.pos.y -= 18;
                bullets.update(1, false);
                bullets.update(1, false);
            }
            const auto grazes = drops();
            for (int seat = 0; seat < start.count; ++seat)
                if (grazes[seat] != 1) return fail("individual bullet grazes");
            auto hit = [&](Enemy& enemy, std::array<int, 3> damage, int bomb = -1) {
                enemy.manager = &game.enemies;
                enemy.globals = &globals;
                enemy.player = &game.player;
                enemy.items = &items;
                enemy.rng = &session.animations.visual_rng;
                enemy.death_script = -1;
                enemy.pos = center;
                enemy.hitbox.x = 20;
                for (int seat = 0; seat < start.count; ++seat) {
                    auto& pilot = game.pilot(seat);
                    for (auto& source : pilot.damage_sources) source.flags = 0;
                    if (!damage[seat]) continue;
                    auto* source = pilot.damage_source(pilot.alloc_circle_damage_source(center, 8, 0, 10, damage[seat]));
                    source->timer.previous = source->timer.current - 1;
                    if (bomb == seat) source->flags |= 4u;
                }
                return enemy.resolve_hits(1.0f);
            };
            items.reset();
            Enemy mob;
            mob.life = 1;
            mob.drop_item_type = kItemSeason;
            mob.season_drop_min = start.count + 1;
            const std::array<int, 3> expected = start.count == 2 ? std::array{1, 3, 0} : std::array{0, 2, 3};
            if (hit(mob, {10, 30, 50}) != 1 || drops() != expected) return fail("weighted season drops");
            items.reset();
            Enemy bomb_target;
            bomb_target.life = 40;
            bomb_target.season_drop_min = 10;
            if (hit(bomb_target, {39, 0, 0}) != 0 || bomb_target.life != 1) return fail("season bomb setup");
            bomb_target.flags |= 0x800u;
            if (hit(bomb_target, {0, 40, 0}, 1) != 1 || drops()[0] != 10) return fail("season bomb overkill");
            items.reset();
            Enemy boss;
            boss.life = 1000;
            boss.season_item_step = 20;
            if (hit(boss, {10, 30, 50})) return fail("season damage fixture");
            const auto progress = drops();
            for (int seat = 0; seat < start.count; ++seat)
                if (progress[seat] != seat + 1) return fail("independent season damage progress");
            std::puts("ok");
            return 0;
        }
        if (command == "coop-aim") {
            Enemy enemy;
            enemy.globals = &globals;
            enemy.player = &game.player;
            const int last = start.count - 1;
            auto& right = game.pilot(last);
            const Vec3 origin{right.pos.x, 180, 0};
            auto aims_at = [&](const Vec3& from, const Vec3& target) {
                const auto seed = session.animations.game_rng.seed;
                enemy.pos = from;
                float x, y, angle;
                EtShooter shot;
                shot.pos = from;
                game.bullets->shoot(shot);
                const auto* bullet = game.bullets->active_head;
                const float expected = atan2_f(target.y - from.y, target.x - from.x);
                return enemy.floating(-9991, x) && enemy.floating(-9990, y) && enemy.floating(-9989, angle) &&
                       x == target.x && y == target.y && angle == expected && bullet && bullet->angle == expected &&
                       session.animations.game_rng.seed == seed;
            };
            if (!aims_at(origin, right.pos)) return fail("coop nearest target");
            enemy.motion1.pos = {game.player.pos.x, 180, 0};
            float angle;
            if (!enemy.floating(-9956, angle) || angle != atan2_f(1, 0)) return fail("coop motion aim origin");
            const auto& previous = game.pilot(last - 1).pos;
            if (!aims_at({(previous.x + right.pos.x) / 2, 180, 0}, previous)) return fail("coop aim tie");
            LineLaserArgs laser;
            laser.origin = origin;
            laser.target_length = 32;
            laser.width = 6;
            laser.ex[0].type = kExAccel;
            laser.ex[0].a = 5;
            laser.ex[0].r = 2;
            laser.ex[0].s = 999;
            const auto id = game.lasers->spawn_line(laser);
            game.lasers->update(1);
            const auto* beam = game.lasers->find_by_id(id);
            if (!beam || beam->angle != atan2_f(1, 0)) return fail("coop laser aim");
            right.hit(session.animations, nullptr);
            if (!aims_at(origin, previous) || !step(110) || !aims_at(origin, right.pos)) return fail("coop aim respawn");
            game.player.on_game_over();
            if (!aims_at(origin, right.pos)) return fail("coop nearest after 1P out");
            if (last == 2) {
                session.coop_input[1].touch = {PlayerTouch::Unlimited, 0, 260 * 128};
                if (!step(1) || !aims_at(origin, previous)) return fail("coop aim vertical distance");
            }
            for (int seat = 1; seat < start.count; ++seat) game.pilot(seat).on_game_over();
            if (!aims_at(origin, {0, 400, 0})) return fail("coop aim with no players");
            std::puts("ok");
            return 0;
        }
        if (continue_test) {
            auto& marisa = game.pilot(first_out);
            auto& input = session.coop_input[first_out];
            auto& anim = session.animations;
            for (int seat = 0; seat < start.count; ++seat) {
                PilotScope selected(globals, seat);
                globals.lives = 0;
                globals.power = globals.power_max;
                globals.season_gauge = globals.season_threshold[3];
                game.pilot(seat).setup_options(anim, globals);
                game.pilot(seat).invincible.set(600);
            }
            input.held = InputState::kShot;
            input.touch = {PlayerTouch::Unlimited, -60 * 128, 260 * 128};
            if (!step(40)) return fail("coop initial shot");
            marisa.hit(anim, nullptr);
            const int frames_before_clear = start.count == 2 ? 43 : 3;
            if (!step(frames_before_clear)) return fail("coop miss");
            input.held = 0;
            game.gui.stage_clear();
            if (!step(60) || (first_out != 0 && (game.player.option_count || game.player.sub_count)))
                return fail("coop stage clear options");
            if (!step(180) || globals.stage != 2 || !globals.stock(first_out).eliminated)
                return fail("coop eliminated across stages");
            if (first_out != 0 && (game.player.option_count != 4 || game.player.sub_count != 3))
                return fail("coop next stage options");
            for (int seat = 0; seat < start.count; ++seat)
                if (seat != first_out) game.pilot(seat).hit(anim, nullptr);
            globals.score = 0;
            if (!step(80) || session.menu.mode != GameMenu::Continue || session.menu.state != GameMenu::MainMenu)
                return fail("coop continue menu");
            input.held = InputState::kShot;
            if (!step(120) || globals.continues != 1 || globals.live_count() != start.count)
                return fail("coop continue");
            input.held |= InputState::kBomb;
            if (!step(1) || !game.pilot_bombs(first_out).main()->active) return fail("coop continue bomb");
            input.held = InputState::kShot;
            input.touch = {PlayerTouch::Unlimited, 120 * 128, 390 * 128};
            if (!step(370) || marisa.pos.x != 120) return fail("coop move after bomb");
            int beams = 0;
            bool autumn = false;
            for (const auto& bullet : marisa.bullets) {
                if (bullet.active != 1) continue;
                const auto* vm = anim.find(bullet.vm);
                if (!vm || vm->entity_offset.x <= 0) continue;
                if (vm->file_slot == marisa.anm->slot && vm->sprite_size.x > 100) ++beams;
                if (vm->file_slot == marisa.sub_anm->slot) autumn = true;
            }
            if (beams != 4) return fail("coop laser after continue");
            if (!autumn) return fail("coop autumn option after continue");
            std::puts("ok");
            return 0;
        }
        if (command == "coop-visuals") {
            RecordingDevice device;
            session.attach_device(&device);
            for (int seat = 0; seat < start.count; ++seat) {
                auto& input = session.coop_input[seat];
                input.held = InputState::kShot | InputState::kSlow;
                input.touch = {PlayerTouch::Unlimited, (seat - 1) * 2800, 48000};
            }
            if (!step(25)) return fail("coop focus input");
            auto view = [&](int viewer) {
                game.gui.viewer = viewer;
                device.begin_frame();
                session.draw_frame();
            };
            auto alpha = [&](u32 id) -> int {
                auto* vm = session.animations.find(id);
                if (!vm) return -2;
                device.begin_frame();
                session.renderer.draw_vm(*vm);
                session.renderer.flush();
                const auto quads = device.quads();
                return quads.empty() ? -1 : int(quads[0].color >> 24);
            };
            const auto first = game.player.focus_vm, second = game.pilot(1).focus_vm;
            const auto option = game.player.options[0].vm;
            view(-1);
            if (alpha(first) != 255 || alpha(second) != 255 || alpha(option) != 255) return fail("spectator focus");
            u32 shot = 0;
            for (const auto& b : game.player.bullets) if (b.active == 1 && alpha(b.vm) > 0) { shot = b.vm; break; }
            if (!shot) return fail("missing live shot");
            const int full = alpha(shot);
            view(1);
            if (alpha(first) != -1 || alpha(second) != 255 || alpha(option) != 72 || alpha(shot) != full * 36 / 255)
                return fail("near teammate visibility");
            view(0);
            if (alpha(first) != 255 || alpha(second) != -1 || alpha(option) != 255 || alpha(shot) != full)
                return fail("local player visibility");
            session.coop_input[0].held = InputState::kShot;
            session.coop_input[0].touch.x = -9500;
            if (!step(1) || game.player.focus_vm) return fail("focus release");
            view(1);
            if (alpha(first) != -1 || alpha(option) != 160) return fail("retiring teammate focus");
            view(-1);
            if (alpha(first) <= 0) return fail("retiring focus lost");
            session.coop_input[1].held |= InputState::kBomb;
            if (!step(30)) return fail("coop bomb input");
            const auto* bomb = game.pilot(1).bomb;
            auto* circle = session.animations.find(bomb->secondary_vm);
            if (!circle) return fail("missing Marisa bomb circle");
            auto circle_alpha = [&](int viewer) {
                view(viewer);
                device.begin_frame();
                session.renderer.draw_vm(*circle);
                for (const auto& op : device.ops)
                    if (op.topology == RenderDevice::Topology::Fan && op.words.size() >= 5) return int(op.words[4] >> 24);
                return -1;
            };
            if (circle_alpha(0) != 16 || circle_alpha(1) != 255 || circle_alpha(-1) != 255)
                return fail("coop bomb circle opacity");
            game.player.hit(session.animations, session.animations.file(8));
            if (!step(14)) return fail("coop miss");
            view(0);
            u32 flash = 0;
            for (auto* node = session.animations.world_head(); node; node = node->next) {
                const auto& vm = *node->owner;
                if (vm.file_slot == 8 && vm.script_index == 30 && alpha(vm.id) == 255) { flash = vm.id; break; }
            }
            if (!flash) return fail("missing local hit flash");
            view(1);
            if (alpha(flash) != 8) return fail("overlapping teammate flashes");
            std::puts("ok");
            return 0;
        }
        if (command == "coop-items") {
            auto& other = globals.stock(1);
            for (int seat = 0; seat < start.count; ++seat) game.pilot(seat).invincible.set(600);
            auto drop = [&](ItemType type) { return game.items->spawn(type, game.player.pos, 0, 0, 0); };
            if (!drop(kItemPower) || !step(1) || globals.power != 100 + start.count)
                return fail("coop small power value");
            globals.power = 199;
            if (!drop(kItemPower) || !step(1) || globals.power != 199 + start.count || game.player.power_level != 2)
                return fail("coop power level");
            globals.power = globals.power_max;
            globals.season_gauge = globals.season_gauge_max;
            if (!drop(kItemPower) || !drop(kItemSeason) || !step(24) ||
                other.power != 100 + start.count || other.season_gauge != start.count)
                return fail("coop redirect overflowing items");
            const int x = game.player.fixed_x;
            auto move = [&](int seat, int dx, int y = 400) {
                session.coop_input[seat].touch = {PlayerTouch::Unlimited, x + dx * 128, y * 128};
            };
            move(0, 0, 100);
            const Vec3 above{game.pilot(1).pos.x, 240, 0};
            if (!step(1) || !game.items->spawn(kItemBigPower, above, 0, 0, 0) || !step(8))
                return fail("coop attract power");
            move(0, 0);
            if (!step(24) || other.power != 200 + start.count) return fail("coop automatic power recipient");
            if (!drop(kItemBigPower) || !step(2)) return fail("coop start power redirect");
            globals.power = 250;
            other.power = other.power_max;
            if (!step(20) || globals.power != 350) return fail("coop retarget in flight");
            globals.power = 400;
            other.power = 100;
            auto tap = [&](u32 key, int count) {
                for (int i = 0; i < count; ++i) {
                    session.coop_input[0].held = key;
                    if (!step(1)) return false;
                    session.coop_input[0].held = 0;
                    if (!step(1)) return false;
                }
                return true;
            };
            auto shown = [&](const char* label) {
                const int first = session.ascii.entry_count();
                game.gui.draw_hud_text(session.ascii);
                for (int i = first; i < session.ascii.entry_count(); ++i)
                    if (!std::strcmp(session.ascii.entry(i).text, label)) return true;
                return false;
            };
            move(1, 21);
            if (!tap(InputState::kShot, 5) || globals.power != 400) return fail("coop transfer out of range");
            move(1, 20);
            if (start.count == 3) {
                move(2, 10);
                globals.stock(2).power = 250;
            }
            other.lives = 0;
            if (!tap(InputState::kShot, 4) || !step(25)) return fail("coop expire power taps");
            if (!tap(InputState::kShot, 4) || !shown("P 4/5") || globals.power != 400)
                return fail("coop power transfer progress");
            FrameState history;
            session.coop_input[0].held = InputState::kShot;
            if (!history.begin(session, 0) || !step(1) || !history.end(session) ||
                globals.power != 300 || !history.restore(session, 0) || globals.power != 400 || other.power != 100 ||
                !step(8) || globals.power != 300 || game.player.power_level != 3 ||
                other.power != 200 || (start.count == 3 && globals.stock(2).power != 250))
                return fail("coop power transfer rollback");
            if (!tap(InputState::kSlow, 3) || !shown("L 3/5") || !tap(InputState::kSlow, 2) || !step(4) ||
                globals.lives != 1 || other.lives != 1 || (start.count == 3 && globals.stock(2).lives != 2))
                return fail("coop individual life transfer");
            other.lives = 0;
            game.pilot(1).hit(session.animations, nullptr);
            if (!step(43) || !other.eliminated || !shown("2P SOS")) return fail("coop rescue position");
            if (!tap(InputState::kSlow, 5) || globals.lives != 0 || other.eliminated || other.lives != 0 ||
                other.power != 200 || other.bombs != 3 || game.pilot(1).state != Player::kNormal ||
                game.pilot(1).invincible.current < 240 || shown("2P SOS")) return fail("coop rescue");
            if (start.count == 3) {
                globals.lives = 7;
                other.lives = globals.stock(2).lives = 8;
                move(2, -20);
                for (int frame = 0; frame < 10; ++frame) {
                    session.coop_input[1].held = session.coop_input[2].held = frame % 2 ? 0 : InputState::kSlow;
                    if (!step(1)) return fail("coop simultaneous transfers");
                }
                if (globals.lives != 8 || other.lives + globals.stock(2).lives != 15)
                    return fail("coop double life debit");
            }
            game.items->reset();
            move(1, 8);
            if (start.count == 3) move(2, 80);
            globals.lives = 2;
            other.lives = 1;
            globals.power = 300;
            other.power = 100;
            if (!game.gui.start_dialogue(0) || !step(1) || !game.world.dialogue)
                return fail("coop dialogue start");
            if (!tap(InputState::kSlow, 4) || globals.lives != 2 || !shown("L 4/5") ||
                !tap(InputState::kSlow, 1) || !step(4) || globals.lives != 1 || other.lives != 2 ||
                !game.world.dialogue)
                return fail("coop dialogue life transfer");
            if (!tap(InputState::kShot, 4) || globals.power != 300 || !shown("P 4/5") ||
                !tap(InputState::kShot, 1) || !step(4) || globals.power != 200 || other.power != 200 ||
                !game.world.dialogue)
                return fail("coop dialogue power transfer");
            session.coop_input[0].held = InputState::kShot;
            if (!step(60) || globals.power != 200 || other.power != 200)
                return fail("coop dialogue held shot");
            std::puts("ok");
            return 0;
        }
        for (int seat = 0; seat < start.count; ++seat) {
            auto& panel = game.gui.hud[seat];
            if (!panel.life_vms[0] || !panel.bomb_vms[7] ||
                panel.life_vms[0]->entity_offset.y != seat * (start.count == 3 ? 216 : 240) ||
                panel.bomb_vms[7]->entity_offset.y != panel.life_vms[0]->entity_offset.y) return fail("coop HUD");
        }
        auto* gauge = session.animations.find(game.gui.panel_vm);
        if (!gauge || gauge->entity_offset.x != 0) return fail("coop local gauge");
        auto* icon = AnmManager::find_child(*gauge, Gui::kSeasonIcon, 0);
        if (!icon || icon->sprite_index != start.season[1] + 0x52) return fail("coop season icon");
        const auto initial_score = globals.score;
        for (int seat = 0; seat < start.count; ++seat) globals.stock(seat).season_gauge = globals.season_threshold[1] - start.count;
        if (!game.items->spawn(kItemSeason, game.pilot(1).pos, 0, 0, 0) || !step(10)) return fail("coop pickup");
        if (globals.score != initial_score + 1 || globals.stock(1).season_gauge != globals.season_threshold[1] ||
            !game.gui.gauge_level_shown) return fail("coop item owner");
        game.gui.refresh_season_gauge();
        if (!game.gui.gauge_level_shown) return fail("coop remote gauge changed local HUD");
        session.coop_input[1].held = InputState::kRelease;
        if (!step(1) || !game.pilot_bombs(1).release_active() || globals.stock(1).season_gauge != 0 ||
            game.gui.gauge_level_shown) return fail("coop release");
        session.coop_input[1].held = 0;
        for (int seat = 0; seat < start.count; ++seat) {
            if (seat != 1 && globals.stock(seat).season_gauge != globals.season_threshold[1] - start.count) return fail("coop other gauge");
        }
        session.coop_input[0].held = InputState::kBomb;
        if (!step(1) || globals.bombs != 2 || globals.stock(1).bombs != 3) return fail("coop bomb owner");
        const Vec3 center = {0, 180, 0};
        for (int seat = 0; seat < start.count; ++seat) {
            auto& pilot = game.pilot(seat);
            for (auto& source : pilot.damage_sources) source.flags = 0;
            auto* source = pilot.damage_source(pilot.alloc_circle_damage_source(center, 8, 0, 10, 20));
            source->timer.previous = source->timer.current - 1;
        }
        auto hits = [&](bool boss, bool bomb, int frames) {
            Enemy enemy;
            enemy.manager = &game.enemies;
            enemy.globals = &globals;
            enemy.player = &game.player;
            enemy.flags = boss ? 0x800000u : 0;
            enemy.pos = center;
            enemy.hitbox.x = 20;
            enemy.life = enemy.life_max = 10000;
            game.enemies.bomb_active = bomb;
            for (int frame = 0; frame < frames; ++frame) enemy.resolve_hits(1.0f);
            return 10000 - enemy.life;
        };
        const int ratio = start.count == 3 ? 9 : 12;
        if (hits(false, false, 1) != 20 * start.count) return fail("coop mob damage");
        if (hits(true, false, 1) != ratio * start.count) return fail("coop boss damage");
        for (auto& source : game.player.damage_sources) if (source.flags & 1u) source.flags |= 4u;
        const int reduced = start.count == 3 ? 5 + 4 + 4 : 13 + 8;
        if (hits(true, true, 20) != reduced * ratio) return fail("coop bomb damage");
        if (hits(false, true, 1) != 20 * start.count) return fail("coop mob bomb damage");
        const int last = start.count - 1;
        game.pilot(last).on_game_over();
        if (!globals.stock(last).eliminated || globals.live_count() != last || (game.flags & GameManager::kMenuOpen))
            return fail("coop partner elimination");
        if (hits(true, false, 1) != (last == 1 ? 20 : 24)) return fail("coop survivor damage");
        if (globals.add_score((i32(globals.extend_threshold()) - globals.score) * 10) != 1 || globals.lives != 3 ||
            globals.stock(last).lives != 2 || (last == 2 && globals.stock(1).lives != 3)) return fail("coop shared extend");
        session.coop_input[0].held = 0;
        if (!session.restart_game(SceneId::Restart, 0) || !step(125) || globals.live_count() != start.count ||
            game.gui.viewer != 1) return fail("coop restart");
        gauge = session.animations.find(game.gui.panel_vm);
        icon = gauge ? AnmManager::find_child(*gauge, Gui::kSeasonIcon, 0) : nullptr;
        if (!icon || icon->sprite_index != start.season[1] + 0x52) return fail("coop restart season");
        auto pickup = [&](ItemType type, int owner, int sound, int expected = 1) {
            session.sfx_events.clear();
            Item* item = game.items->spawn(type, game.pilot(owner).pos, 0, 0, 0);
            if (!item) return false;
            const int frames = type == kItemSeason ? 10 : 1;
            for (int frame = 0; frame < frames && item->state; ++frame) game.items->update(1.0f);
            const auto& sounds = session.sfx_events.ids;
            return !item->state && globals.active_seat == 0 && game.items->player == &game.player &&
                   std::count(sounds.begin(), sounds.end(), 0x25) == 1 &&
                   std::count(sounds.begin(), sounds.end(), sound) == expected;
        };
        for (int seat = 0; seat < start.count; ++seat) {
            globals.stock(seat).season_gauge = globals.season_threshold[1] - start.count;
            if (!pickup(kItemSeason, seat, 0x3f, seat == game.gui.viewer) ||
                globals.stock(seat).season_gauge != globals.season_threshold[1])
                return fail("coop season level feedback");
        }
        if (!pickup(kItemBomb, last, 0x2e) || !pickup(kItemLife, 1, 0x11)) return fail("coop pickup feedback");
        for (int seat = 0; seat < start.count; ++seat) {
            const auto& panel = game.gui.hud[seat];
            const auto& stock = globals.stock(seat);
            if (stock.bombs != 4 || stock.lives != 3 || panel.bomb_vms[3]->pending_interrupt != 2 ||
                panel.life_vms[2]->pending_interrupt != 2) return fail("coop shared bomb and life");
        }
        globals.bomb_fragments = 4;
        globals.stock(1).bomb_fragments = 2;
        if (!pickup(kItemBombFragment, 1, 0x2e) || globals.bombs != 5 || globals.bomb_fragments ||
            globals.stock(1).bombs != 4 || globals.stock(1).bomb_fragments != 3 ||
            game.gui.hud[1].bomb_vms[4]->pending_interrupt != 10 ||
            (last == 2 && globals.stock(2).bomb_fragments != 1)) return fail("coop individual fragment rollover");
        globals.bombs = globals.lives = 8;
        globals.stock(1).bomb_fragments = 4;
        if (!pickup(kItemBombFragmentAlt, 0, 0x2e) || !pickup(kItemBomb, 0, 0x2e) || !pickup(kItemLife, 0, 0x11) ||
            globals.bombs != 8 || globals.bomb_fragments || globals.lives != 8 || globals.bomb_fragment_items != 1 ||
            globals.stock(1).bombs != 6 || globals.stock(1).bomb_fragments || globals.stock(1).lives != 4)
            return fail("coop capped collector");
        Enemy boss;
        boss.manager = &game.enemies;
        boss.globals = &globals;
        boss.player = &game.player;
        for (int seat = 0; seat < start.count; ++seat) globals.stock(seat).season_gauge = globals.season_threshold[1];
        boss.run_frame_hook(Enemy::FrameHook::DrainPowerAndSeason);
        for (int seat = 0; seat < start.count; ++seat) {
            if (globals.stock(seat).season_gauge || globals.stock(seat).power) return fail("coop scripted drain");
        }
        game.player.on_game_over();
        if (boss.target_position().x != game.pilot(1).pos.x) return fail("coop target after 1P elimination");
        globals.bombs = globals.lives = 0;
        if (!pickup(kItemBomb, 1, 0x2e) || !pickup(kItemLife, 1, 0x11) || globals.bombs || globals.lives ||
            globals.stock(1).bombs != 7 || globals.stock(1).lives != 5) return fail("coop eliminated pickup");
        std::puts("ok");
        return 0;
    }
    if ((command == "game-run" || command == "game-digest" || command == "game-draw") && argc >= 8) {
        // 直接进入场景 7（跳过启动幕/标题），每帧注入 held 位并按 tools/oracle/game-oracle.py 的规范字段导出 Player 状态。
        // 参数：<th16.dat> <stage> <shot> <season> <frames> <input "f:held,..."> [enemies "f:count,..."] [dialogue "f:v,..."]
        // 输入脚本语义与 game-oracle --input 相同：第 f 帧（0 起）起 held 持续到下一事件；"@<路径>" 从文件读入。
        // enemies/dialogue 为其它管理器未移植时的 PlayerWorld 外部输入（oracle 快照 enemy_count / dialogue 字段）。
        // game-draw：与 game-run 同参，末尾加 <out.jsonl> [from_frame] [--draw-only | --state-digest | --through-ending]。
        // --draw-only 保留逐帧绘制和场景切换数据，跳过标准输出中的玩法快照。
        // --state-digest 在绘制链运行后取玩法快照，标准输出用 game-digest 的摘要格式。
        // --through-ending 从同一局继续记录结局和 Staff Roll，直到结局结束。
        // <out.jsonl> 的两种写法：
        //   "digest:<dst>"  每帧一行整段摘要（DrawDigest.hpp，tools/oracle/draw-compare.py frame_digests 同口径；tests/draw-long.test.mjs）
        //   "fd:<n>"        直接使用继承来的文件描述符（两种行格式都可，经管道流式读，整段不落盘）
        const bool draw_mode = command == "game-draw";
        const std::string_view draw_option = draw_mode && argc >= 17 ? argv[argc - 1] : "";
        const bool draw_ending = draw_option == "--through-ending";
        const bool draw_only = draw_option == "--draw-only" || draw_ending;
        const bool draw_with_state_digest = draw_option == "--state-digest";
        const bool digest_only = command == "game-digest" || draw_with_state_digest;
        std::FILE* draw_out = nullptr;
        bool digest_mode = false;
        int draw_from = 1;
        if (draw_mode) {
            if (argc < 16) return fail("game-draw needs <out.jsonl>");
            const char* destination = argv[15];
            if (std::strncmp(destination, "digest:", 7) == 0) {
                digest_mode = true;
                destination += 7;
            }
#if defined(__wasi__)
            draw_out = std::fopen(destination, "w");
#else
            if (std::strncmp(destination, "fd:", 3) == 0) draw_out = fdopen(std::atoi(destination + 3), "w");
            else draw_out = std::fopen(destination, "w");
#endif
            if (draw_out == nullptr) return fail("cannot open draw output");
            if (argc >= 18 || (argc == 17 && !draw_only && !draw_with_state_digest)) draw_from = std::atoi(argv[16]);
        }
        const int stage = std::atoi(argv[3]);
        const int shot = std::atoi(argv[4]);
        const int season = std::atoi(argv[5]);
        const int frames = std::atoi(argv[6]);
        struct Event { int frame; i32 value; };
        auto parse_schedule = [&](const char* spec, std::vector<Event>& out) -> bool {
            // "@<路径>"：脚本从文件读入（长通关脚本会超过命令行单参数的长度上限），首尾空白忽略
            std::string text;
            const char* p = spec;
            if (*p == '@') {
                std::vector<u8> bytes;
                if (!read_file(p + 1, bytes)) return false;
                while (!bytes.empty() && (bytes.back() == '\n' || bytes.back() == '\r' || bytes.back() == ' ' || bytes.back() == '\t'))
                    bytes.pop_back();
                text.assign(bytes.begin(), bytes.end());
                p = text.c_str();
            }
            while (*p) {
                char* endp = nullptr;
                const long frame = std::strtol(p, &endp, 10);
                if (endp == p || *endp != ':') return false;
                p = endp + 1;
                const long v = std::strtol(p, &endp, 0);
                out.push_back({int(frame), i32(v)});
                p = endp;
                if (*p == ',') ++p;
            }
            return true;
        };
        std::vector<Event> input_script, enemy_script, dialogue_script;
        if (!parse_schedule(argv[7], input_script)) return fail("bad input script");
        if (argc >= 9 && !parse_schedule(argv[8], enemy_script)) return fail("bad enemies script");
        if (argc >= 10 && !parse_schedule(argv[9], dialogue_script)) return fail("bad dialogue script");

        GameSession session;
        if (!session.open(dat.data(), u32(dat.size()))) return fail(session.failure.c_str());
        BgmPlaybackTrace bgm_trace(session.globals);
        if (digest_only && std::getenv("TH16_TRACE_BGM") != nullptr) session.music.output = &bgm_trace;
        session.run_draw_chains = draw_mode;   // 非 draw 模式与不跑 0x4015a0 的 oracle 同口径
        RecordingDevice device;
        if (draw_mode) session.attach_device(&device);
        session.globals.stage = stage;
        session.globals.stage_copy = stage;
        session.globals.shot = shot;
        session.globals.season = season;
        // argv[14] = mode（game-oracle.py --mode 同口径）：0 普通 / 1 练习 / 2 符卡练习；0x449190 普通模式默认 replay_slot = -1
        session.globals.set_mode((argc >= 15 && argv[14][0] != '\0') ? std::atoi(argv[14]) : 0);
        if (!enemy_script.empty()) {
            session.sync_enemy_count = false;
            session.globals.replay_slot = 0;  // 旧 player.json 桩在 replay_slot=0 下录制
        }
        if (argc >= 11 && argv[10][0] != '\0') session.globals.difficulty = std::atoi(argv[10]);
        if (argc >= 12 && argv[11][0] != '\0') session.globals.replay_slot = std::atoi(argv[11]);
        // TH16_DEMO=<demoN.rpy>（game-oracle.py --demo 同口径）：0x43ce10 case 0xd 标题演示——bec bit6、0x42d700(1)，
        // 机体 / 难度 / 季节 / 首段关卡取自回放（stage/shot/season 参数被覆盖）
        i32 replay_mode = 0;
        if (const char* demo = std::getenv("TH16_DEMO")) {
            if (!session.load_replay_file(demo)) return fail(session.failure.c_str());
            session.apply_replay_start(-1);
            session.globals.flags |= 0x40u;
            replay_mode = 1;
        }
        // TH16_REPLAY=<th16_XX.rpy>：标题 Replay 选槽口径（bit6 不置）；TH16_RECORD_DIR=<目录>：跑完后 0x448400 写 th16_01.rpy
        if (const char* replay = std::getenv("TH16_REPLAY")) {
            if (!session.load_replay_file(replay)) return fail(session.failure.c_str());
            session.apply_replay_start(-1);
            replay_mode = 1;
        }
        const char* record_dir = std::getenv("TH16_RECORD_DIR");
        if (record_dir != nullptr) session.save_directory = record_dir;
        if (!session.start_game_direct(replay_mode)) return fail(session.failure.c_str());
        // 可选残机覆盖（game-oracle.py --lives 同口径：装载完成后写 DAT_004a57f4），用于无输入长程对拍不被 Game Over 截断
        if (argc >= 13 && argv[12][0] != '\0') {
            session.globals.lives = std::atoi(argv[12]);
            session.restamp_replay_globals();
        }
        // refill != 0：每帧开始前把残机补回 lives（game-oracle.py --refill-lives 同口径）；原版残机显示 0x42c280 只有 8 槽，
        // 不能直接写入 > 8 的残机数，长程无输入对拍只能靠补满越过 Game Over
        const int refill_lives = (argc >= 14 && argv[13][0] != '\0' && std::atoi(argv[13]) != 0) ? session.globals.lives : -1;

        // TH16_TRACE_GAME_RNG=<frame>（1 起）：该帧每次游戏 RNG（DAT_004a6d80）调用按正在运行的 ANM VM 归因写到 stderr，
        // 与 game-oracle.py --trace-rng --trace-game-rng 的 (脚本号, 精灵号) 对照
        struct RngTraceState { GameSession* session; int frame; int current; } trace_state{&session, 0, 0};
        if (const char* env = std::getenv("TH16_TRACE_GAME_RNG")) {
            trace_state.frame = std::atoi(env);
            static RngTraceState* s_trace = nullptr;
            s_trace = &trace_state;
            g_rng_trace = [](const Rng& rng, int step) {
                if (s_trace == nullptr || s_trace->current != s_trace->frame) return;
                if (&rng != &s_trace->session->animations.game_rng) return;
                const AnmVm* vm = s_trace->session->animations.running_vm;
                std::fprintf(stderr, "rng frame=%d step=%d slot=%d script=%d sprite=%d\n", s_trace->current, step,
                             vm != nullptr ? vm->file_slot : -1, vm != nullptr ? vm->script_index : -1,
                             vm != nullptr ? vm->sprite_index : -1);
            };
        }

        // TH16_VM_DUMP=<帧>：该帧进入 AnmRenderer::draw_vm 的每个 VM 打一行身份（与 game-oracle.py --vm-dump 对照）
        const char* vm_dump_env = std::getenv("TH16_VM_DUMP");
        // 取值 "<帧>" 或 "<起帧>-<止帧>"
        int vm_dump_frame = -1, vm_dump_end = -1;
        if (vm_dump_env != nullptr) {
            if (std::sscanf(vm_dump_env, "%d-%d", &vm_dump_frame, &vm_dump_end) == 1) vm_dump_end = vm_dump_frame;
        }
        const char* dump_layers_env = std::getenv("TH16_DUMP_LAYERS");
        const int dump_layers_frame = dump_layers_env != nullptr ? std::atoi(dump_layers_env) : 0;

        constexpr size_t kSnapshotBytes = 0x568;
        u64 digest = 0xcbf29ce484222325ull;
        u64 enm_digest = 0xcbf29ce484222325ull;
        u64 bul_digest = 0xcbf29ce484222325ull;
        u64 vm_digest = 0xcbf29ce484222325ull;
        u64 item_digest = 0xcbf29ce484222325ull;
        u64 spell_digest = 0xcbf29ce484222325ull;
        u64 laser_digest = 0xcbf29ce484222325ull;
        u64 bomb_digest = 0xcbf29ce484222325ull;
        u64 menu_digest = 0xcbf29ce484222325ull;
        auto feed_menu_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { menu_digest ^= u8(v >> (8 * i)); menu_digest *= 0x100000001b3ull; } };
        u64 sound_digest = 0xcbf29ce484222325ull;
        auto feed_sound_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { sound_digest ^= u8(v >> (8 * i)); sound_digest *= 0x100000001b3ull; } };
        // GameMenu（game-oracle.py menu_digest 同口径）：[frame, game_flags, game_speed, continues, continues_left, 音效数, 音效…,
        // 菜单有无] + [mode, prev_mode, state, timer×3, timer2×3, cursor×4, name_cursor×3, vm×2, name_len, practice, no_rank,
        // kind, saved_sound, saved_speed, flags]
        auto menu_words = [&](std::vector<u32>& w) {
            const GameGlobals& g = session.globals;
            w.push_back(session.game.flags);
            w.push_back(bits(session.supervisor.game_speed));
            w.push_back(u32(g.continues));
            w.push_back(u32(g.continues_left));
            w.push_back(u32(session.sfx_events.ids.size()));
            for (i32 id : session.sfx_events.ids) w.push_back(u32(id));
            w.push_back(session.menu_live ? 1u : 0u);
            if (!session.menu_live) return;
            const GameMenu& m = session.menu;
            const u32 body[] = {u32(m.mode), u32(m.previous_mode), u32(m.state), u32(m.timer.previous), u32(m.timer.current),
                                bits(m.timer.current_f), u32(m.timer2.previous), u32(m.timer2.current), bits(m.timer2.current_f),
                                u32(m.cursor.index), u32(m.cursor_previous), u32(m.cursor.count), u32(m.cursor.disabled_count),
                                u32(m.name_cursor.index), u32(m.name_cursor_previous), u32(m.name_cursor.count),
                                m.menu_vm != 0 ? 1u : 0u, m.screenshot_vm != 0 ? 1u : 0u, u32(m.name_length), u32(m.practice),
                                u32(m.no_rank), u32(m.kind), u32(m.saved_sound_state), bits(m.saved_game_speed), m.flags};
            w.insert(w.end(), std::begin(body), std::end(body));
        };
        auto feed_spell_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { spell_digest ^= u8(v >> (8 * i)); spell_digest *= 0x100000001b3ull; } };
        auto feed_laser_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { laser_digest ^= u8(v >> (8 * i)); laser_digest *= 0x100000001b3ull; } };
        auto feed_bomb_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { bomb_digest ^= u8(v >> (8 * i)); bomb_digest *= 0x100000001b3ull; } };
        // 炸弹 / 季节解放（game-oracle.py bomb_digest 同口径）：公共区 24 字 + 阴阳玉数 + 每枚 21 字
        auto bomb_class_index = [](const char* name) -> u32 {
            static const char* const kNames[] = {"ReimuA", "CirnoA", "AyaA", "MarisaA", "ReimuSub", "CirnoSub", "AyaSub", "MarisaSub", "AllSub"};
            for (u32 i = 0; i < 9; ++i) if (std::strcmp(kNames[i], name) == 0) return i;
            return 0xffffffffu;
        };
        auto bomb_words = [&](const Bomb& b, std::vector<u32>& w) {
            const u32 head[] = {bomb_class_index(b.class_name()), bits(b.pos.x), bits(b.pos.y), bits(b.pos.z), bits(b.sweep_speed),
                                bits(b.angle), u32(b.active), u32(b.timer.previous), u32(b.timer.current), bits(b.timer.current_f),
                                b.primary_vm != 0 ? 1u : 0u, b.secondary_vm != 0 ? 1u : 0u, u32(b.started_in_spell), u32(b.role),
                                u32(b.release_level), bits(b.release_bonus), bits(b.shown_bonus), u32(b.popup_timer.previous),
                                u32(b.popup_timer.current), bits(b.popup_timer.current_f), u32(b.popup_level),
                                bits(b.popup_pos.x), bits(b.popup_pos.y), bits(b.popup_pos.z)};
            w.insert(w.end(), std::begin(head), std::end(head));
            const ReimuBomb* reimu = b.as_reimu();
            w.push_back(reimu ? u32(reimu->orbs.size()) : 0u);
            if (reimu) for (const ReimuBomb::Orb& o : reimu->orbs) {
                const u32 orb[] = {o.vm != 0 ? 1u : 0u, bits(o.motion.pos.x), bits(o.motion.pos.y), bits(o.motion.pos.z),
                                   bits(o.motion.speed), bits(o.motion.angle), bits(o.motion.radius),
                                   bits(o.motion.velocity.x), bits(o.motion.velocity.y), bits(o.motion.velocity.z), o.motion.mode,
                                   u32(o.active), u32(o.timer.previous), u32(o.timer.current), bits(o.timer.current_f),
                                   bits(o.delta.x), bits(o.delta.y), bits(o.delta.z), o.target_id, u32(o.index), u32(o.damage_source)};
                w.insert(w.end(), std::begin(orb), std::end(orb));
            }
        };
        // 激光（game-oracle.py laser_snapshot 同口径）：公共区 33 字 + 采样点数 + 每采样点 5 字
        auto laser_words = [&](const Laser& l, std::vector<u32>& w) {
            const u32 head[] = {u32(l.kind), l.lifecycle, u32(l.state), u32(l.id), u32(l.bullet_type), u32(l.bullet_color),
                                bits(l.pos.x), bits(l.pos.y), bits(l.pos.z), bits(l.velocity.x), bits(l.velocity.y), bits(l.velocity.z),
                                bits(l.angle), bits(l.length), bits(l.width), bits(l.speed), bits(l.start_drawn_len),
                                u32(l.ex_index), l.ex_flags, u32(l.no_cancel),
                                u32(l.age_timer.previous), u32(l.age_timer.current), bits(l.age_timer.current_f),
                                u32(l.graze_timer[0].previous), u32(l.graze_timer[0].current), bits(l.graze_timer[0].current_f),
                                u32(l.frame_timer.previous), u32(l.frame_timer.current), bits(l.frame_timer.current_f)};
            for (u32 v : head) w.push_back(v);
            const i32 node_count = l.kind == LaserKind::Curve ? std::max(0, std::min(l.curve.node_count, 0x40)) : 0;
            w.push_back(u32(node_count));
            for (i32 i = 0; i < node_count && i < i32(l.curve_nodes.size()); ++i) {
                const CurveNode& nd = l.curve_nodes[u32(i)];
                const u32 words[] = {bits(nd.pos.x), bits(nd.pos.y), bits(nd.pos.z), bits(nd.angle), bits(nd.speed)};
                for (u32 v : words) w.push_back(v);
            }
        };
        constexpr size_t kLaserHeadWords = 29;
        auto feed = [&](const u8* p, size_t n) { for (size_t i = 0; i < n; ++i) { digest ^= p[i]; digest *= 0x100000001b3ull; } };
        auto feed_vm_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { vm_digest ^= u8(v >> (8 * i)); vm_digest *= 0x100000001b3ull; } };
        // 敌人 ANM VM（oracle enemy_vm_snapshot 同口径）：[槽, 脚本, 精灵, entity_offset×3, pos×3, rotation.z, flags_lo, flags_hi, 年龄]
        auto enemy_vm_words = [&](const Enemy& e, std::vector<u32>& w) {
            for (int slot = 0; slot < Enemy::kVmSyncSlots; ++slot) {
                const AnmVm* vm = session.animations.find(e.vm_ids[slot]);
                if (vm == nullptr) continue;
                const u32 words[] = {u32(slot), u32(vm->script_index), u32(vm->sprite_index),
                                     bits(vm->entity_offset.x), bits(vm->entity_offset.y), bits(vm->entity_offset.z),
                                     bits(vm->pos.x), bits(vm->pos.y), bits(vm->pos.z), bits(vm->rotation.z),
                                     vm->flags_lo, vm->flags_hi, u32(vm->age.current)};
                for (u32 v : words) w.push_back(v);
            }
        };
        auto feed_u32 = [&](u32 v) { u8 b[4] = {u8(v), u8(v >> 8), u8(v >> 16), u8(v >> 24)}; feed(b, 4); };
        auto feed_enm = [&](const u8* p, size_t n) { for (size_t i = 0; i < n; ++i) { enm_digest ^= p[i]; enm_digest *= 0x100000001b3ull; } };
        auto feed_bul_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { bul_digest ^= u8(v >> (8 * i)); bul_digest *= 0x100000001b3ull; } };
        auto feed_item_u32 = [&](u32 v) { for (int i = 0; i < 4; ++i) { item_digest ^= u8(v >> (8 * i)); item_digest *= 0x100000001b3ull; } };
        auto item_vm_color = [](const AnmVm& vm) { return u32(vm.color[0]) | (u32(vm.color[1]) << 8) | (u32(vm.color[2]) << 16) | (u32(vm.color[3]) << 24); };
        auto feed_enm_u32 = [&](u32 v) { u8 b[4] = {u8(v), u8(v >> 8), u8(v >> 16), u8(v >> 24)}; feed_enm(b, 4); };
        auto timer3 = [&](const Timer& t, std::vector<u32>& w) { w.push_back(u32(t.previous)); w.push_back(u32(t.current)); w.push_back(bits(t.current_f)); };
        auto vec3 = [&](const Vec3& v, std::vector<u32>& w) { w.push_back(bits(v.x)); w.push_back(bits(v.y)); w.push_back(bits(v.z)); };
        auto has = [](u32 id) -> u32 { return id != 0 ? 1u : 0u; };
        auto print_words = [&](const char* key, const std::vector<u32>& w, size_t from, size_t count) {
            std::printf("\"%s\":[", key);
            for (size_t i = 0; i < count; ++i) std::printf("%s%u", i ? "," : "", w[from + i]);
            std::printf("]");
        };

        if (!digest_only) std::printf("{\"stage\":%d,\"shot\":%d,\"season\":%d,\"frames\":[", stage, shot, season);
        int frames_from = 1;
        if (const char* env = std::getenv("TH16_FRAMES_FROM")) frames_from = std::atoi(env);
        int frames_every = 1;
        if (!digest_only && !draw_only) {
            if (const char* env = std::getenv("TH16_FRAMES_EVERY")) {
                const char* end = env + std::strlen(env);
                const auto [parsed, error] = std::from_chars(env, end, frames_every);
                if (error != std::errc{} || parsed != end || frames_every <= 0)
                    return fail("TH16_FRAMES_EVERY must be a positive 32-bit integer");
            }
        }
        bool first_printed = true;
        i32 held = 0;
        i32 enemy_hold = -1;
        i32 dialogue_hold = -1;
        // 提供了 enemies/dialogue 时间表时，由桩接管 PlayerWorld 对应字段（保持“最后一次赋值”语义）
        if (!enemy_script.empty()) session.sync_enemy_count = false;
        // 与 game-oracle.py 同口径：游戏场景结束（回标题 / 结局 / 退出）后没有 GameManager 可对拍，
        // 在该帧停止，不再记录帧；scene_exit 为切换到的场景号
        i32 scene_exit = -1;
        i32 exit_frame = 0;
        i32 ending_exit_frame = 0;
        for (int f = 0; f < frames; ++f) {
            for (const Event& e : input_script) if (e.frame == f) held = e.value;
            for (const Event& e : enemy_script) if (e.frame == f) enemy_hold = e.value;
            for (const Event& e : dialogue_script) if (e.frame == f) dialogue_hold = e.value;
            if (enemy_hold >= 0) session.game.world.enemy_count = enemy_hold;
            if (dialogue_hold >= 0) session.game.world.dialogue = dialogue_hold != 0;
            session.injected_input = u32(held);
            if (exit_frame == 0 && refill_lives >= 0 && session.globals.lives < refill_lives)
                session.globals.lives = refill_lives;
            bgm_trace.frame = f + 1;
            trace_state.current = f + 1;
            device.begin_frame();
            if (f + 1 >= vm_dump_frame && f + 1 <= vm_dump_end) session.renderer.trace_frame = f + 1;
            session.renderer.trace_current = f + 1;
            if (!session.logic_step()) return fail(session.failure.c_str());
            if (!session.game_live) {
                if (exit_frame == 0) {
                    scene_exit = i32(session.supervisor.current);
                    exit_frame = f + 1;
                }
                // 游戏段参考截止于切换前一帧。结局参考从同一局的切换帧开始。
                if (!draw_ending || scene_exit != i32(SceneId::Ending)) break;
                if (!session.ending_live) {
                    ending_exit_frame = f + 1;
                    break;
                }
            }
            if (draw_out != nullptr && f + 1 >= draw_from) {
                if (digest_mode) write_digest_line(draw_out, f + 1, device.ops);
                else device.write_frame(draw_out, f + 1);
            }
            // TH16_DIGEST_DUMP=<frame>（1 起）：digest 模式下把该帧的结构行写到标准误（DrawDigest.hpp，口径排查用）
            if (digest_mode) {
                if (const char* dump = std::getenv("TH16_DIGEST_DUMP"); dump != nullptr && std::atoi(dump) == f + 1)
                    dump_structure_lines(stderr, device.ops);
            }
            // TH16_DUMP_LAYERS=<frame>（1 起）：该帧绘制后把各层的 VM 列到 stderr（层 / 槽 / 脚本 / 精灵 / 渲染模式 / 位置 /
            // 颜色 / 标志），用于和 oracle 的 draw 记录逐 VM 对账
            if (dump_layers_frame == f + 1) {
                for (int layer = 0; layer < AnmManager::kLayerCount; ++layer) {
                    for (const AnmVm* vm = session.animations.layer_chain(layer); vm != nullptr; vm = vm->layer_next) {
                        std::fprintf(stderr, "layer=%02x id=%u slot=%d script=%d sprite=%d/%d mode=%d pos=(%g,%g,%g) "
                                     "color=%02x%02x%02x%02x flags=%08x/%08x\n", layer, vm->id, vm->file_slot, vm->script_index,
                                     vm->sprite_index, vm->sprite_source_slot, vm->render_mode(), double(vm->pos.x), double(vm->pos.y), double(vm->pos.z),
                                     vm->color[3], vm->color[2], vm->color[1], vm->color[0], vm->flags_lo, vm->flags_hi);
                    }
                }
            }
            if (draw_only || (!digest_only && (f + 1 < frames_from || (f + 1) % frames_every != 0))) continue;
            const Player& pl = session.game.player;
            const GameGlobals& g = session.globals;
            std::vector<u32> w;
            w.push_back(u32(f + 1));
            w.push_back(u32(g.game_frame));
            w.push_back(u32(g.stage_frame));
            w.push_back(session.game_input.held);
            w.push_back(session.game_input.pressed);
            w.push_back(u32(g.power));
            w.push_back(u32(g.season_gauge));
            const size_t player_begin = w.size();
            w.push_back(u32(pl.state));
            vec3(pl.pos, w);
            w.push_back(u32(pl.fixed_x)); w.push_back(u32(pl.fixed_y));
            timer3(pl.state_timer, w); timer3(pl.timer2, w); timer3(pl.timer3, w);
            w.push_back(u32(pl.direction));
            w.push_back(u32(pl.last_move_x)); w.push_back(u32(pl.last_move_y));
            w.push_back(u32(pl.focus)); w.push_back(has(pl.focus_vm));
            w.push_back(u32(pl.speed)); w.push_back(u32(pl.speed_focus)); w.push_back(u32(pl.speed_diag)); w.push_back(u32(pl.speed_diag_focus));
            vec3(pl.velocity, w); vec3(pl.last_velocity, w);
            w.push_back(u32(pl.velocity_ix)); w.push_back(u32(pl.velocity_iy));
            w.push_back(u32(pl.option_lag)); w.push_back(u32(pl.gather_counter)); w.push_back(bits(pl.speed_mult));
            vec3(pl.push, w);
            w.push_back(u32(pl.option_count)); w.push_back(u32(pl.power_level)); w.push_back(u32(pl.sub_count)); w.push_back(pl.flags);
            timer3(pl.invincible, w);
            timer3(pl.shot_timer, w); timer3(pl.shot_timer2, w);
            vec3(pl.rect_min, w); vec3(pl.rect_max, w);
            vec3(pl.hit_radius, w); vec3(pl.item_radius, w); vec3(pl.graze_radius, w);
            vec3(pl.item_rect_min, w); vec3(pl.item_rect_max, w);
            vec3(pl.graze_rect_min, w); vec3(pl.graze_rect_max, w);
            vec3(pl.item_rect2_min, w); vec3(pl.item_rect2_max, w);
            w.push_back(u32(pl.scale_active)); w.push_back(bits(pl.scale));
            const size_t options_begin = w.size();
            auto push_option = [&](const PlayerOption& o) {
                w.push_back(u32(o.active));
                w.push_back(u32(o.target_x)); w.push_back(u32(o.target_y));
                w.push_back(u32(o.x)); w.push_back(u32(o.y));
                w.push_back(u32(o.offset_x)); w.push_back(u32(o.offset_y)); w.push_back(u32(o.focus_offset_x)); w.push_back(u32(o.focus_offset_y));
                w.push_back(has(o.vm)); w.push_back(has(o.vm_front));
                w.push_back(u32(o.index)); w.push_back(u32(o.snap));
            };
            for (const PlayerOption& o : pl.options) push_option(o);
            for (const PlayerOption& o : pl.sub_options) push_option(o);
            // 射击系统：shot_misc、类型 2 冷却表、上次伤害源下标、活动自机弹、活动伤害源、本帧音效
            const size_t shooting_begin = w.size();
            w.push_back(u32(pl.shot_misc)); w.push_back(u32(pl.shot_misc_b));
            for (i32 c : pl.option_cooldown) w.push_back(u32(c));
            w.push_back(u32(pl.last_damage_index));
            std::vector<const PlayerBullet*> live_bullets;
            for (const PlayerBullet& b : pl.bullets) if (b.active != 0) live_bullets.push_back(&b);
            w.push_back(u32(live_bullets.size()));
            for (const PlayerBullet* b : live_bullets) {
                w.push_back(u32(b->index)); w.push_back(b->flags); w.push_back(has(b->vm));
                timer3(b->timer, w);
                vec3(b->motion.pos, w); w.push_back(bits(b->motion.speed)); w.push_back(bits(b->motion.angle));
                vec3(b->motion.velocity, w);
                w.push_back(b->motion.mode); w.push_back(u32(b->active)); w.push_back(u32(b->target)); w.push_back(u32(b->damage));
                w.push_back(bits(b->hit_w)); w.push_back(bits(b->hit_h));
                w.push_back(b->shot_id); w.push_back(u32(b->damage_source));
            }
            std::vector<int> live_sources;
            for (int i = 0; i < Player::kDamageSourceCount; ++i) if ((pl.damage_sources[i].flags & 1u) != 0) live_sources.push_back(i);
            w.push_back(u32(live_sources.size()));
            for (int i : live_sources) {
                const DamageSource& d = pl.damage_sources[i];
                w.push_back(u32(i + 1)); w.push_back(d.flags); w.push_back(bits(d.f04)); w.push_back(bits(d.f08));
                w.push_back(bits(d.angle)); w.push_back(bits(d.angular_speed)); w.push_back(bits(d.size_x)); w.push_back(bits(d.size_y));
                vec3(d.motion.pos, w);
                const u32* motion_rest = reinterpret_cast<const u32*>(&d.motion) + 3;   // +0x28..+0x5f：pos2 … mode
                for (int k = 0; k < 14; ++k) w.push_back(motion_rest[k]);
                timer3(d.timer, w);
                w.push_back(u32(d.damage));
                w.push_back(u32(d.f78)); w.push_back(u32(d.f7c)); w.push_back(u32(d.f80)); w.push_back(u32(d.f84));
                w.push_back(u32(d.owner)); w.push_back(u32(d.f8c)); w.push_back(u32(d.kind));
            }
            // oracle 只记录 Player 代码段（0x440000..0x449000）登记的音效
            w.push_back(u32(session.player_sfx_events.size()));
            for (i32 s : session.player_sfx_events) w.push_back(u32(s));
            for (u32 v : w) feed_u32(v);
            feed(reinterpret_cast<const u8*>(&pl.vm), kSnapshotBytes);
            {
                u32 live_enm = 0;
                for (const auto& ep : session.game.enemies.enemies) if (ep) ++live_enm;
                feed_enm_u32(u32(f + 1));
                feed_enm_u32(u32(session.game.enemies.enemy_count));
                feed_enm_u32(live_enm);
                for (const auto& ep : session.game.enemies.enemies) {
                    if (!ep) continue;
                    const Enemy& e = *ep;
                    feed_enm_u32(e.id);
                    feed_enm_u32(e.flags);
                    const u32* m1 = reinterpret_cast<const u32*>(&e.motion1);
                    const u32* m2 = reinterpret_cast<const u32*>(&e.motion2);
                    for (int k = 0; k < 17; ++k) feed_enm_u32(m1[k]);
                    for (int k = 0; k < 17; ++k) feed_enm_u32(m2[k]);
                    feed_enm_u32(bits(e.primary.time));
                    feed_enm_u32(u32(e.primary.routine));
                    feed_enm_u32(u32(e.primary.instruction_offset));
                    feed_enm_u32(u32(e.life));
                    feed_enm_u32(u32(e.life_max));
                    if (const char* rn = e.routine_name()) feed_enm(reinterpret_cast<const u8*>(rn), std::strlen(rn));
                }
                // 敌人 ANM VM（game-oracle.py enemy_vm_digest 同口径）：[frame, 敌人数] + 每敌人 [id, VM 数] + 每 VM 13 字
                feed_vm_u32(u32(f + 1));
                feed_vm_u32(live_enm);
                for (const auto& ep : session.game.enemies.enemies) {
                    if (!ep) continue;
                    std::vector<u32> vw;
                    enemy_vm_words(*ep, vw);
                    feed_vm_u32(ep->id);
                    feed_vm_u32(u32(vw.size() / 13));
                    for (u32 v : vw) feed_vm_u32(v);
                }
            }
            // 敌弹（game-oracle.py bullet_digest 同口径）：[frame, count, len] + 每弹 25 字
            {
                u32 live_bul = 0;
                const BulletManager* bm = session.game.bullets_live ? session.game.bullets.get() : nullptr;
                if (bm) for (const Bullet* b = bm->active_head; b; b = b->active_next) ++live_bul;
                feed_bul_u32(u32(f + 1));
                feed_bul_u32(u32(bm ? bm->active_count : 0));
                feed_bul_u32(live_bul);
                if (bm) for (const Bullet* b = bm->active_head; b; b = b->active_next) {
                    const u32 words[] = {u32(b->index), b->flags, u32(b->state), u32(i32(b->type)), u32(i32(b->color)),
                                         bits(b->pos.x), bits(b->pos.y), bits(b->pos.z),
                                         bits(b->velocity.x), bits(b->velocity.y), bits(b->velocity.z),
                                         bits(b->speed), bits(b->angle), bits(b->hitbox.x), bits(b->hitbox.y),
                                         bits(b->scale), u32(b->ex_index), b->ex_flags,
                                         u32(b->timer.previous), u32(b->timer.current), bits(b->timer.current_f),
                                         u32(b->vm_main.sprite_index)};
                    for (u32 v : words) feed_bul_u32(v);
                }
            }
            // 道具 + 资源（game-oracle.py item_digest 同口径）：[frame, active, spawned, 资源 10 字] + 每道具 24 字
            {
                const ItemManager* im = session.game.items_live ? session.game.items.get() : nullptr;
                const u32 head[] = {u32(f + 1), u32(im ? im->active_count : 0), u32(im ? im->spawn_count : 0),
                                    u32(g.score), u32(g.lives), u32(g.bombs), u32(g.bomb_fragments), u32(g.point_value),
                                    u32(g.point_items), u32(g.collect_sum), u32(g.collect_count), u32(g.collect_indicator),
                                    u32(g.bomb_fragment_items)};
                for (u32 v : head) feed_item_u32(v);
                if (im) for (const Item& it : im->items) {
                    if (it.state == 0) continue;
                    const auto* indicator = it.index < ItemManager::kNormalSlots ? &im->indicators[it.index] : nullptr;
                    const u32 words[] = {u32(it.index), u32(it.state), u32(it.type), u32(it.offscreen_indicator),
                                         bits(it.pos.x), bits(it.pos.y), bits(it.pos.z),
                                         bits(it.velocity.x), bits(it.velocity.y), bits(it.velocity.z),
                                         bits(it.speed), bits(it.angle), bits(it.attract_speed), u32(it.counter), u32(it.flag),
                                         u32(it.timer.previous), u32(it.timer.current), bits(it.timer.current_f),
                                         u32(it.vm.script_index), u32(it.vm.sprite_index), it.vm.flags_lo, item_vm_color(it.vm),
                                         indicator ? u32(indicator->script_index) : 0, indicator ? u32(indicator->sprite_index) : 0,
                                         indicator ? indicator->flags_lo : 0};
                    for (u32 v : words) feed_item_u32(v);
                }
            }
            // 激光（game-oracle.py laser_digest 同口径）：[frame, count, len] + 每激光公共区 + 采样点
            {
                const LaserManager* lm = session.game.lasers_live ? session.game.lasers.get() : nullptr;
                feed_laser_u32(u32(f + 1));
                feed_laser_u32(u32(lm ? lm->lasers.size() : 0));
                feed_laser_u32(u32(lm ? lm->lasers.size() : 0));
                if (lm) for (const auto& lp : lm->lasers) {
                    std::vector<u32> lw;
                    laser_words(*lp, lw);
                    for (u32 v : lw) feed_laser_u32(v);
                }
            }
            {
                feed_menu_u32(u32(f + 1));
                std::vector<u32> mw;
                menu_words(mw);
                for (u32 v : mw) feed_menu_u32(v);
            }
            // 音效请求（game-oracle.py sound_digest 同口径）：[frame, 请求数, (声部, 声像)…]
            {
                const SoundRequests& sr = session.sfx_events;
                feed_sound_u32(u32(f + 1));
                feed_sound_u32(u32(sr.ids.size()));
                for (size_t i = 0; i < sr.ids.size(); ++i) {
                    feed_sound_u32(u32(sr.ids[i]));
                    feed_sound_u32(u32(sr.pans[i]));
                }
            }
            // 炸弹 / 季节解放（game-oracle.py bomb_digest 同口径）：[frame] + 两只对象各 [有无] + 字段
            {
                feed_bomb_u32(u32(f + 1));
                for (const Bomb* b : {session.game.bombs.main(), session.game.bombs.release()}) {
                    feed_bomb_u32(b != nullptr ? 1u : 0u);
                    if (b == nullptr) continue;
                    std::vector<u32> bw;
                    bomb_words(*b, bw);
                    for (u32 v : bw) feed_bomb_u32(v);
                }
            }
            // 符卡（game-oracle.py spell_digest 同口径）：[frame, flags, timer×3, id, bonus, bonus_initial, time_limit,
            // count, state, vm 有无×5, dialogue, boss_ids×3, enemy_bonus×2, spell_id]
            {
                const Spellcard& sc = session.spellcard;
                const EnemyManager& em = session.game.enemies;
                const u32 words[] = {u32(f + 1), sc.flags, u32(sc.timer.previous), u32(sc.timer.current), bits(sc.timer.current_f),
                                     u32(sc.id), u32(sc.bonus), u32(sc.bonus_initial), u32(sc.time_limit), u32(sc.capture_count),
                                     u32(sc.state), has(sc.vm_ids[0]), has(sc.vm_ids[1]), has(sc.vm_ids[2]), has(sc.vm_ids[3]),
                                     has(sc.vm_ids[4]), u32(session.game.world.dialogue ? 1 : 0),
                                     em.boss_ids[0], em.boss_ids[1], em.boss_ids[2],
                                     u32(g.enemy_bonus_pending), u32(g.enemy_bonus), u32(g.spell_id)};
                for (u32 v : words) feed_spell_u32(v);
            }
            if (digest_only) continue;

            std::printf("%s{\"frame\":%d,\"stage\":%d,\"game_frame\":%d,\"stage_frame\":%d,\"input\":[%u,%u],\"power\":%d,\"season_gauge\":%d,"
                        "\"enemy_count\":%d,\"dialogue\":%d,\"rng\":[%u,%u],\"game_rng\":[%u,%u],\"player\":{",
                        first_printed ? "" : ",", f + 1, g.stage, g.game_frame, g.stage_frame, session.game_input.held, session.game_input.pressed,
                        g.power, g.season_gauge, session.game.world.enemy_count, session.game.world.dialogue ? 1 : 0,
                        u32(session.animations.visual_rng.seed), session.animations.visual_rng.calls,
                        u32(session.animations.game_rng.seed), session.animations.game_rng.calls);
            first_printed = false;
            size_t at = player_begin;
            std::printf("\"state\":%d,", i32(w[at])); at += 1;
            print_words("pos", w, at, 3); at += 3; std::printf(",");
            std::printf("\"pos_fixed\":[%d,%d],", i32(w[at]), i32(w[at + 1])); at += 2;
            std::printf("\"timers\":[");
            for (int t = 0; t < 3; ++t) { std::printf("%s[%d,%d,%u]", t ? "," : "", i32(w[at]), i32(w[at + 1]), w[at + 2]); at += 3; }
            std::printf("],");
            std::printf("\"dir\":%d,\"last_move\":[%d,%d],\"focus\":%d,\"focus_vm\":%u,", i32(w[at]), i32(w[at + 1]), i32(w[at + 2]), i32(w[at + 3]), w[at + 4]); at += 5;
            print_words("speeds", w, at, 4); at += 4; std::printf(",");
            print_words("velocity", w, at, 8); at += 8; std::printf(",");
            std::printf("\"option_lag\":%d,\"counter\":%d,\"speed_mult\":%u,", i32(w[at]), i32(w[at + 1]), w[at + 2]); at += 3;
            print_words("ext_velocity", w, at, 3); at += 3; std::printf(",");
            std::printf("\"option_count\":%d,\"power_level\":%d,\"sub_count\":%d,\"flags\":%u,", i32(w[at]), i32(w[at + 1]), i32(w[at + 2]), w[at + 3]); at += 4;
            print_words("invincible", w, at, 3); at += 3; std::printf(",");
            std::printf("\"shot_timers\":[");
            for (int t = 0; t < 2; ++t) { std::printf("%s[%d,%d,%u]", t ? "," : "", i32(w[at]), i32(w[at + 1]), w[at + 2]); at += 3; }
            std::printf("],");
            print_words("rects", w, at, 6); at += 6; std::printf(",");
            print_words("radii", w, at, 9); at += 9; std::printf(",");
            print_words("rects2", w, at, 18); at += 18; std::printf(",");
            std::printf("\"scale\":[%d,%u],", i32(w[at]), w[at + 1]); at += 2;
            if (at != options_begin) return fail("snapshot layout mismatch");
            std::printf("\"options\":[");
            for (int i = 0; i < Player::kOptionCount + Player::kSubOptionCount; ++i) {
                const u32* o = &w[options_begin + size_t(i) * 13];
                std::printf("%s{\"active\":%d,\"target\":[%d,%d],\"pos\":[%d,%d],\"offset\":[%d,%d,%d,%d],\"vm\":[%u,%u],\"index\":%d,\"snap\":%d}",
                            i ? "," : "", i32(o[0]), i32(o[1]), i32(o[2]), i32(o[3]), i32(o[4]), i32(o[5]), i32(o[6]), i32(o[7]), i32(o[8]),
                            o[9], o[10], i32(o[11]), i32(o[12]));
            }
            std::printf("],");
            at = shooting_begin;
            std::printf("\"shot_misc\":[%d,%u],", i32(w[at]), w[at + 1]); at += 2;
            print_words("cooldown", w, at, 16); at += 16; std::printf(",");
            std::printf("\"last_damage_index\":%d,", i32(w[at])); at += 1;
            const u32 bullet_count = w[at]; at += 1;
            std::printf("\"bullets\":[");
            for (u32 i = 0; i < bullet_count; ++i) {
                const u32* b = &w[at];
                std::printf("%s{\"index\":%d,\"flags\":%u,\"vm\":%u,\"timer\":[%d,%d,%u],\"pos\":[%u,%u,%u],\"speed\":%u,\"angle\":%u,"
                            "\"velocity\":[%u,%u,%u],\"mode\":%u,\"active\":%d,\"target\":%d,\"damage\":%d,\"size\":[%u,%u],\"shot_id\":%u,\"damage_source\":%d}",
                            i ? "," : "", i32(b[0]), b[1], b[2], i32(b[3]), i32(b[4]), b[5], b[6], b[7], b[8], b[9], b[10],
                            b[11], b[12], b[13], b[14], i32(b[15]), i32(b[16]), i32(b[17]), b[18], b[19], b[20], i32(b[21]));
                at += 22;
            }
            std::printf("],");
            const u32 source_count = w[at]; at += 1;
            std::printf("\"damage_sources\":[");
            for (u32 i = 0; i < source_count; ++i) {
                const u32* d = &w[at];
                std::printf("%s{\"index\":%d,\"flags\":%u,\"f04\":[%u,%u],\"angle\":%u,\"angular_speed\":%u,\"size\":[%u,%u],\"pos\":[%u,%u,%u],",
                            i ? "," : "", i32(d[0]), d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8], d[9], d[10]);
                print_words("motion", w, at + 11, 14);
                std::printf(",\"timer\":[%d,%d,%u],\"damage\":%d,", i32(d[25]), i32(d[26]), d[27], i32(d[28]));
                print_words("tail", w, at + 29, 7);
                std::printf("}");
                at += 36;
            }
            std::printf("],");
            const u32 sfx_count = w[at]; at += 1;
            print_words("sfx", w, at, sfx_count); at += sfx_count;
            if (at != w.size()) return fail("snapshot layout mismatch (shooting)");
            std::printf(",\"vm\":\"");
            const u8* raw = reinterpret_cast<const u8*>(&pl.vm);
            for (size_t i = 0; i < kSnapshotBytes; ++i) std::printf("%02x", raw[i]);
            std::printf("\"},\"enemies\":{\"count\":%d,\"enemies\":[", session.game.enemies.enemy_count);
            bool first_enm = true;
            for (const auto& ep : session.game.enemies.enemies) {
                if (!ep) continue;
                const Enemy& e = *ep;
                const char* rname = e.routine_name();
                std::printf("%s{\"id\":%u,\"flags\":%u,\"pos\":[%.9g,%.9g,%.9g],",
                            first_enm ? "" : ",", e.id, e.flags, e.pos.x, e.pos.y, e.pos.z);
                first_enm = false;
                auto print_motion = [&](const char* key, const MotionState& m) {
                    const u32* mw = reinterpret_cast<const u32*>(&m);
                    std::printf("\"%s\":[", key);
                    for (int k = 0; k < 17; ++k) std::printf("%s%u", k ? "," : "", mw[k]);
                    std::printf("]");
                };
                print_motion("motion1", e.motion1); std::printf(",");
                print_motion("motion2", e.motion2); std::printf(",");
                std::printf("\"ctx\":[%.9g,%d,%d,", e.primary.time, e.primary.routine, e.primary.instruction_offset);
                if (rname) std::printf("\"%s\"", rname); else std::printf("null");
                std::printf("],\"hp\":[%d,%d,%d,%d],\"vms\":[", e.life, e.life_max, e.life_display, e.life_budget);
                std::vector<u32> vw;
                enemy_vm_words(e, vw);
                for (size_t k = 0; k < vw.size(); k += 13) {
                    std::printf("%s[", k ? "," : "");
                    for (size_t j = 0; j < 13; ++j) std::printf("%s%u", j ? "," : "", vw[k + j]);
                    std::printf("]");
                }
                std::printf("],\"sprite_size\":[%u,%u]}", bits(e.sprite_size.x), bits(e.sprite_size.y));
            }
            std::printf("]}");
            {
                const BulletManager* bm = session.game.bullets_live ? session.game.bullets.get() : nullptr;
                std::printf(",\"bullets\":{\"count\":%d,\"bullets\":[", bm ? bm->active_count : 0);
                bool first_bul = true;
                if (bm) for (const Bullet* b = bm->active_head; b; b = b->active_next) {
                    std::printf("%s{\"index\":%d,\"flags\":%u,\"state\":%u,\"type\":%d,\"color\":%d,\"pos\":[%u,%u,%u],\"vel\":[%u,%u,%u],"
                                "\"speed\":%u,\"angle\":%u,\"hitbox\":[%u,%u],\"scale\":%u,\"ex_index\":%d,\"ex_flags\":%u,"
                                "\"timer\":[%d,%d,%u],\"sprite_id\":%d}",
                                first_bul ? "" : ",", b->index, b->flags, u32(b->state), i32(b->type), i32(b->color),
                                bits(b->pos.x), bits(b->pos.y), bits(b->pos.z), bits(b->velocity.x), bits(b->velocity.y), bits(b->velocity.z),
                                bits(b->speed), bits(b->angle), bits(b->hitbox.x), bits(b->hitbox.y), bits(b->scale), b->ex_index, b->ex_flags,
                                b->timer.previous, b->timer.current, bits(b->timer.current_f), b->vm_main.sprite_index);
                    first_bul = false;
                }
                std::printf("]}");
            }
            {
                // 道具（game-oracle.py item_snapshot 同口径）：按池下标顺序列出 state != 0 的槽
                const ItemManager* im = session.game.items_live ? session.game.items.get() : nullptr;
                std::printf(",\"items\":{\"active\":%d,\"spawned\":%d,\"point_counter\":[%d,%d],\"scale\":%u,\"items\":[",
                            im ? im->active_count : 0, im ? im->spawn_count : 0, im ? im->point_active : 0, im ? im->serial : 0,
                            bits(im ? im->attract_scale : 1.0f));
                bool first_item = true;
                if (im) for (const Item& it : im->items) {
                    if (it.state == 0) continue;
                    const auto* indicator = it.index < ItemManager::kNormalSlots ? &im->indicators[it.index] : nullptr;
                    std::printf("%s{\"index\":%d,\"state\":%d,\"type\":%d,\"type2\":%d,\"pos\":[%u,%u,%u],\"vel\":[%u,%u,%u],"
                                "\"speed\":%u,\"angle\":%u,\"timer\":[%d,%d,%u,%d,%u],\"attract_speed\":%u,\"counter\":%d,\"serial\":%d,"
                                "\"flag\":%d,\"vm\":[%d,%d,%u,%u,%d,%d,%u]}",
                                first_item ? "" : ",", it.index, it.state, it.type, it.offscreen_indicator,
                                bits(it.pos.x), bits(it.pos.y), bits(it.pos.z), bits(it.velocity.x), bits(it.velocity.y), bits(it.velocity.z),
                                bits(it.speed), bits(it.angle), it.timer.previous, it.timer.current, bits(it.timer.current_f),
                                it.timer.speed_slot, it.timer.flags, bits(it.attract_speed), it.counter, it.serial, it.flag,
                                it.vm.script_index, it.vm.sprite_index, it.vm.flags_lo,
                                u32(it.vm.color[0]) | (u32(it.vm.color[1]) << 8) | (u32(it.vm.color[2]) << 16) | (u32(it.vm.color[3]) << 24),
                                indicator ? indicator->script_index : 0, indicator ? indicator->sprite_index : 0,
                                indicator ? indicator->flags_lo : 0);
                    first_item = false;
                }
                std::printf("]},\"resources\":{\"score\":%d,\"extend_index\":%d,\"lives\":%d,\"life_fragments\":%d,\"bombs\":%d,"
                            "\"bomb_fragments\":%d,\"point_value\":%d,\"point_value_max\":%d,\"point_items\":%d,\"graze\":%d,"
                            "\"collect\":[%d,%d,%d,%d],\"collect_pos\":[%u,%u,%u]}",
                            g.score, g.extend_index, g.lives, g.life_fragments, g.bombs, g.bomb_fragments, g.point_value,
                            g.point_value_max, g.point_items, g.graze, g.collect_sum, g.collect_count, g.collect_indicator,
                            g.bomb_fragment_items, bits(g.collect_pos.x), bits(g.collect_pos.y), bits(g.collect_pos.z));
            }
            {
                // 激光快照（game-oracle.py laser_snapshot 同口径）：按链表顺序
                const LaserManager* lm = session.game.lasers_live ? session.game.lasers.get() : nullptr;
                std::printf(",\"lasers\":{\"count\":%d,\"next_handle\":%d,\"lasers\":[", lm ? int(lm->lasers.size()) : 0,
                            lm ? lm->next_handle : 0);
                bool first_laser = true;
                if (lm) for (const auto& lp : lm->lasers) {
                    std::vector<u32> lw;
                    laser_words(*lp, lw);
                    const u32* h = lw.data();
                    std::printf("%s{\"kind\":%d,\"lc\":%u,\"state\":%d,\"id\":%d,\"type\":%d,\"color\":%d,\"pos\":[%u,%u,%u],\"vel\":[%u,%u,%u],"
                                "\"angle\":%u,\"length\":%u,\"width\":%u,\"speed\":%u,\"start_drawn\":%u,\"ex_index\":%d,\"ex_flags\":%u,"
                                "\"no_cancel\":%d,\"age\":[%d,%d,%u],\"graze\":[%d,%d,%u],\"frame\":[%d,%d,%u],\"nodes\":[",
                                first_laser ? "" : ",", i32(h[0]), h[1], i32(h[2]), i32(h[3]), i32(h[4]), i32(h[5]),
                                h[6], h[7], h[8], h[9], h[10], h[11], h[12], h[13], h[14], h[15], h[16], i32(h[17]), h[18], i32(h[19]),
                                i32(h[20]), i32(h[21]), h[22], i32(h[23]), i32(h[24]), h[25], i32(h[26]), i32(h[27]), h[28]);
                    const u32 node_count = lw[kLaserHeadWords];
                    for (u32 i = 0; i < node_count; ++i) {
                        const u32* nd = &lw[kLaserHeadWords + 1 + size_t(i) * 5];
                        std::printf("%s[%u,%u,%u,%u,%u]", i ? "," : "", nd[0], nd[1], nd[2], nd[3], nd[4]);
                    }
                    std::printf("]}");
                    first_laser = false;
                }
                std::printf("]}");
            }
            {
                // 炸弹 / 季节解放快照（game-oracle.py bomb_snapshot 同口径）
                static const char* const kBombClassNames[] = {"ReimuA", "CirnoA", "AyaA", "MarisaA", "ReimuSub", "CirnoSub", "AyaSub", "MarisaSub", "AllSub"};
                std::printf(",\"bombs\":{");
                const Bomb* pair[2] = {session.game.bombs.main(), session.game.bombs.release()};
                for (int k = 0; k < 2; ++k) {
                    std::printf("%s\"%s\":", k ? "," : "", k ? "sub" : "main");
                    const Bomb* b = pair[k];
                    if (b == nullptr) { std::printf("null"); continue; }
                    std::vector<u32> bw;
                    bomb_words(*b, bw);
                    const u32* h = bw.data();
                    std::printf("{\"class\":\"%s\",\"pos\":[%u,%u,%u],\"angular\":%u,\"angle\":%u,\"active\":%d,\"timer\":[%u,%u,%u,%u,%u],"
                                "\"vm\":[%u,%u],\"in_spell\":%d,\"kind\":%d,\"level\":%d,\"bonus\":%u,\"bonus_shown\":%u,"
                                "\"popup\":[%u,%u,%u,%u,%u],\"popup_level\":%d,\"popup_pos\":[%u,%u,%u],\"orbs\":[",
                                h[0] < 9 ? kBombClassNames[h[0]] : "?", h[1], h[2], h[3], h[4], h[5], i32(h[6]), h[7], h[8], h[9],
                                u32(b->timer.speed_slot), b->timer.flags, h[10], h[11], i32(h[12]), i32(h[13]), i32(h[14]), h[15], h[16],
                                h[17], h[18], h[19], u32(b->popup_timer.speed_slot), b->popup_timer.flags, i32(h[20]), h[21], h[22], h[23]);
                    const u32 orb_count = h[24];
                    const ReimuBomb* reimu = b->as_reimu();
                    for (u32 i = 0; i < orb_count; ++i) {
                        const u32* o = &bw[25 + size_t(i) * 21];
                        const Timer& ot = reimu->orbs[i].timer;
                        std::printf("%s{\"vm\":%u,\"pos\":[%u,%u,%u],\"speed\":%u,\"angle\":%u,\"radius\":%u,\"center\":[%u,%u,%u],"
                                    "\"mode\":%u,\"active\":%d,\"timer\":[%u,%u,%u,%u,%u],\"delta\":[%u,%u,%u],\"target\":%u,\"index\":%d,"
                                    "\"source\":%d}",
                                    i ? "," : "", o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8], o[9], o[10], i32(o[11]),
                                    o[12], o[13], o[14], u32(ot.speed_slot), ot.flags, o[15], o[16], o[17], o[18], i32(o[19]),
                                    i32(o[20]));
                    }
                    std::printf("]}");
                }
                std::printf("}");
            }
            {
                // 符卡快照（game-oracle.py spell_snapshot 同口径）
                const Spellcard& sc = session.spellcard;
                const EnemyManager& em = session.game.enemies;
                std::printf(",\"spell\":{\"flags\":%u,\"timer\":[%u,%u,%u],\"id\":%d,\"bonus\":%d,\"bonus_initial\":%d,"
                            "\"time_limit\":%d,\"count\":%d,\"state\":%d,\"vm\":[%u,%u,%u,%u,%u],\"dialogue\":%d,"
                            "\"boss_ids\":[%u,%u,%u],\"enemy_bonus\":[%d,%d],\"spell_id\":%d}",
                            sc.flags, u32(sc.timer.previous), u32(sc.timer.current), bits(sc.timer.current_f), sc.id, sc.bonus,
                            sc.bonus_initial, sc.time_limit, sc.capture_count, sc.state, has(sc.vm_ids[0]), has(sc.vm_ids[1]),
                            has(sc.vm_ids[2]), has(sc.vm_ids[3]), has(sc.vm_ids[4]), session.game.world.dialogue ? 1 : 0,
                            em.boss_ids[0], em.boss_ids[1], em.boss_ids[2], g.enemy_bonus_pending, g.enemy_bonus, g.spell_id);
            }
            if (const Msg* m = session.game.gui.dialogue.get()) {
                // 对话 Msg 快照（game-oracle.py msg_snapshot 同口径）
                std::printf(",\"msg\":{\"entry\":%d,\"pc\":%u,\"age\":%d,\"timer\":%d,\"wait\":%d,\"ecl_release\":%d,"
                            "\"flags\":%u,\"lines\":[%d,%d],\"side\":%d,\"text_pos\":[%u,%u],\"width\":%u,\"box_index\":%d,\"vm\":[",
                            m->entry, u32(m->pc - session.game.gui.msg_data.data()), m->age.current, m->timer.current,
                            m->wait.current, m->ecl_release, m->flags, m->lines_written, m->lines_cleared, m->side,
                            bits(m->text_pos.x), bits(m->text_pos.y), bits(m->text_width), m->box_index);
                const u32 vms[12] = {m->portrait_vm, m->face_vms[0], m->face_vms[1], m->face_vms[2], m->face_vms[3], m->frame_vm,
                                     m->text_vms[0], m->text_vms[1], m->text_vms[2], m->text_vms[3], m->name_vm, m->box_vm};
                for (int i = 0; i < 12; ++i) std::printf("%s%u", i ? "," : "", has(vms[i]));
                std::printf("]}");
            } else {
                std::printf(",\"msg\":null");
            }
            {
                // GameMenu 快照（game-oracle.py menu_snapshot 同口径）
                const GameGlobals& g = session.globals;
                const SoundRequests& sound = session.sfx_events;
                std::printf(",\"menu\":{\"game_flags\":%u,\"game_speed\":%u,\"continues_used\":%d,\"continues_left\":%d,\"sfx\":[",
                            session.game.flags, bits(session.supervisor.game_speed), g.continues, g.continues_left);
                for (size_t i = 0; i < sound.ids.size(); ++i) std::printf("%s%d", i ? "," : "", sound.ids[i]);
                std::printf("],\"sfx_pan\":[");
                for (size_t i = 0; i < sound.pans.size(); ++i) std::printf("%s%d", i ? "," : "", sound.pans[i]);
                std::printf("],\"menu\":");
                if (!session.menu_live) std::printf("null}");
                else {
                    const GameMenu& m = session.menu;
                    std::printf("{\"mode\":%d,\"prev_mode\":%d,\"state\":%d,\"timer\":[%u,%u,%u,%u,%u],\"timer2\":[%u,%u,%u,%u,%u],"
                                "\"cursor\":[%d,%d,%d,%d],\"name_cursor\":[%d,%d,%d],\"vm\":[%u,%u],\"name_len\":%d,\"practice\":%d,"
                                "\"no_rank\":%d,\"kind\":%d,\"saved_sound\":%d,\"saved_speed\":%u,\"flags\":%u}}",
                                i32(m.mode), i32(m.previous_mode), i32(m.state), u32(m.timer.previous), u32(m.timer.current),
                                bits(m.timer.current_f), u32(m.timer.speed_slot), m.timer.flags, u32(m.timer2.previous),
                                u32(m.timer2.current), bits(m.timer2.current_f), u32(m.timer2.speed_slot), m.timer2.flags,
                                m.cursor.index, m.cursor_previous, m.cursor.count, m.cursor.disabled_count, m.name_cursor.index,
                                m.name_cursor_previous, m.name_cursor.count, m.menu_vm != 0 ? 1u : 0u, m.screenshot_vm != 0 ? 1u : 0u,
                                m.name_length, m.practice, m.no_rank, m.kind, m.saved_sound_state, bits(m.saved_game_speed), m.flags);
                }
            }
            if (const StageManager* sm = session.game.stage.get()) {
                // 背景脚本位置（game-oracle.py stage_vm 同口径：ins 为字节偏移）
                const i32 ins_offset = (sm->ins_index >= 0 && sm->ins_index < i32(sm->std.script.size()))
                                           ? i32(sm->std.script[size_t(sm->ins_index)].offset) : -1;
                std::printf(",\"stage_vm\":{\"frame\":%d,\"ins\":%d,\"flags\":%u}", sm->frame, ins_offset, sm->flags);
            }
            std::printf("}");
        }
        if (digest_only)
            std::printf("stage=%d shot=%d season=%d frames=%d scene_exit=%d exit_frame=%d digest=%016llx enemies=%016llx bullets=%016llx enemy_vms=%016llx items=%016llx spell=%016llx lasers=%016llx bombs=%016llx menu=%016llx sound=%016llx bgm=%s\n",
                        stage, shot, season, frames, scene_exit, exit_frame, (unsigned long long)digest, (unsigned long long)enm_digest,
                        (unsigned long long)bul_digest, (unsigned long long)vm_digest, (unsigned long long)item_digest,
                        (unsigned long long)spell_digest, (unsigned long long)laser_digest, (unsigned long long)bomb_digest,
                        (unsigned long long)menu_digest, (unsigned long long)sound_digest,
                        session.music.current.empty() ? "-" : session.music.current.c_str());
        else {
            std::printf("],\"scene_exit\":%d,\"exit_frame\":%d", scene_exit, exit_frame);
            if (draw_ending) std::printf(",\"ending_exit_frame\":%d", ending_exit_frame);
            std::printf("}\n");
        }
        if (record_dir != nullptr) {
            session.prepare_replay_save(session.globals.stage);
            if (!session.save_replay_slot(1, "TEST")) return fail(session.failure.c_str());
        }
        if (!session.game.enemies.unknown_ops.empty()) {
            std::fprintf(stderr, "unknown_ecl_ops=");
            for (size_t i = 0; i < session.game.enemies.unknown_ops.size(); ++i)
                std::fprintf(stderr, "%s%d", i ? "," : "", session.game.enemies.unknown_ops[i]);
            std::fprintf(stderr, "\n");
        }
        if (draw_out != nullptr) {
            std::fclose(draw_out);
            // 未实现的 render mode 计数：对拍前先看这里有没有缺口
            for (u32 mode = 0; mode < 32; ++mode)
                if (session.renderer.unimplemented_modes[mode] != 0)
                    std::fprintf(stderr, "unimplemented_render_mode=%u count=%u\n", mode, session.renderer.unimplemented_modes[mode]);
            for (u32 hook = 0; hook < 8; ++hook)
                if (session.renderer.unimplemented_draw_callbacks[hook] != 0)
                    std::fprintf(stderr, "unimplemented_draw_callback=%u count=%u\n", hook, session.renderer.unimplemented_draw_callbacks[hook]);
        }
        return 0;
    }
    if (command == "scene-boot" && argc >= 4) {
        // 与 Application 共用 GameSession：Boot→Title→主菜单。
        // 可选输入脚本："frame:bits,frame:bits,..."（bits 为 InputState 位，十六进制/十进制，持续 1 帧）；
        // "skip" 置 DAT_004c1800 & 0x180 直接放行启动幕等待。
        const int frames = std::atoi(argv[3]);
        GameSession session;
        if (!session.open(dat.data(), u32(dat.size()))) return fail(session.failure.c_str());
        if (const char* demo = std::getenv("TH16_REPLAY_DIR")) session.demo_directory = demo;
        else {
            // games/th16/original 同级的 demo/，或 artifacts/th16/dat 扁平 demoN.rpy
            session.demo_directory = std::string(argv[2]);
            auto slash = session.demo_directory.find_last_of("/\\");
            if (slash != std::string::npos) session.demo_directory.resize(slash);
        }
        struct Key { int frame; u32 bits; };
        struct PadPress { int frame; i32 button; };
        std::vector<Key> script;
        std::vector<PadPress> pads;
        bool unlock_spells = false;
        bool dump_ascii = false;
        bool dump_text = false;
        const char* draw_path = nullptr;
        int draw_from = 1;
        i32 title_origin = -1;
        bool room_preview = false;
        int spell_return[3] = {-1, -1, -1};
        bool trace_scenes = false;
        bool wall_clock = false;   // 宿主墙钟按 60Hz 推进（成绩文件计时 0x42dbc0 等）
        std::vector<std::pair<int, int>> dik_presses;
        struct Reach { int shot, difficulty, stage; };
        std::vector<Reach> reaches;
        std::vector<Reach> clears;
        for (int a = 4; a < argc; ++a) {
            if (std::strcmp(argv[a], "skip") == 0) { session.supervisor.config_flags |= Supervisor::kSkipBootFlags; continue; }
            if (std::strcmp(argv[a], "room-preview") == 0) { room_preview = true; continue; }
            if (std::strncmp(argv[a], "cfg=", 4) == 0) { session.config_flags = u32(std::strtoul(argv[a] + 4, nullptr, 0)); continue; }
            if (std::strcmp(argv[a], "ascii") == 0) { dump_ascii = true; continue; }
            if (std::strncmp(argv[a], "draw=", 5) == 0) { draw_path = argv[a] + 5; continue; }
            if (std::strncmp(argv[a], "draw-from=", 10) == 0) { draw_from = std::atoi(argv[a] + 10); continue; }
            if (std::strcmp(argv[a], "text") == 0) { dump_text = true; continue; }
            if (std::strcmp(argv[a], "unlock-spells") == 0) { unlock_spells = true; continue; }
            if (std::strncmp(argv[a], "origin=", 7) == 0) { title_origin = std::atoi(argv[a] + 7); continue; }
            if (std::strncmp(argv[a], "spell-return=", 13) == 0) {
                // DAT_004a2970 / 0049f2dc / 0049f2d8：符卡练习返回标题时要还原的分组 / 列表 / 条目
                std::sscanf(argv[a] + 13, "%d,%d,%d", &spell_return[0], &spell_return[1], &spell_return[2]);
                continue;
            }
            if (std::strncmp(argv[a], "score=", 6) == 0) { session.score_path = argv[a] + 6; continue; }
            if (std::strncmp(argv[a], "config=", 7) == 0) { session.config_path = argv[a] + 7; session.load_config(); continue; }
            if (std::strcmp(argv[a], "wall") == 0) { wall_clock = true; continue; }
            if (std::strcmp(argv[a], "scenes") == 0) { trace_scenes = true; continue; }
            if (std::strncmp(argv[a], "dik=", 4) == 0) {
                // dik=帧:DIK码,…：该帧键盘快照里置 0x80（只持续一帧）
                for (const char* p = argv[a] + 4; *p;) {
                    char* end = nullptr;
                    const long fr = std::strtol(p, &end, 0);
                    if (*end != ':') return fail("bad dik");
                    const long code = std::strtol(end + 1, &end, 0);
                    dik_presses.push_back({int(fr), int(code)});
                    p = *end == ',' ? end + 1 : end;
                }
                continue;
            }
            if (std::strncmp(argv[a], "reach=", 6) == 0) {
                // 练习到达位 +0x519d（机体块, 难度, 关卡）：等价于该关已非回放装载过
                int r[3] = {-1, -1, -1};
                std::sscanf(argv[a] + 6, "%d,%d,%d", &r[0], &r[1], &r[2]);
                reaches.push_back({r[0], r[1], r[2]});
                continue;
            }
            if (std::strncmp(argv[a], "clear=", 6) == 0) {
                // 未续关通关次数 +0x5184（机体块, 难度）置 1：0x44a800 / 0x44a850 / 0x44a8e0 的输入
                int c[2] = {-1, -1};
                std::sscanf(argv[a] + 6, "%d,%d", &c[0], &c[1]);
                clears.push_back({c[0], c[1], 0});
                continue;
            }
            const char* p = argv[a];
            while (*p) {
                char* endp = nullptr;
                // "Pframe:button" → 该帧手柄按钮 button 按下（0x401c30 快照；Key Config 捕获 / 0x4018e0 合成）
                if (*p == 'P' || *p == 'p') {
                    const long frame = std::strtol(p + 1, &endp, 10);
                    if (endp == p + 1 || *endp != ':') return fail("bad pad script");
                    p = endp + 1;
                    const long code = std::strtol(p, &endp, 0);
                    pads.push_back({int(frame), i32(code)});
                    p = endp;
                    if (*p == ',') ++p;
                    continue;
                }
                const long frame = std::strtol(p, &endp, 10);
                if (endp == p || *endp != ':') return fail("bad input script");
                p = endp + 1;
                const unsigned long b = std::strtoul(p, &endp, 0);
                script.push_back({int(frame), u32(b)});
                p = endp;
                if (*p == ',') ++p;
            }
        }
        if (!session.begin_boot()) return fail(session.failure.c_str());
        if (title_origin >= 0) session.globals.title_origin = title_origin;
        session.globals.spell_return_group = spell_return[0];
        session.globals.spell_return_list = spell_return[1];
        session.globals.spell_return_entry = spell_return[2];
        for (const Reach& r : reaches) {
            if (r.shot < 0 || r.shot >= ScoreFile::kShots || r.difficulty < 0 || r.stage < 0 ||
                r.difficulty * 8 + r.stage >= ScoreFile::kPracticeSlots)
                return fail("bad reach");
            session.scores.mark_practice_reached(r.shot, r.difficulty, r.stage);
        }
        for (const Reach& c : clears) {
            if (c.shot < 0 || c.shot >= ScoreFile::kShots || c.difficulty < 0 || c.difficulty >= ScoreFile::kDifficulties)
                return fail("bad clear");
            session.scores.blocks[c.shot].no_continue_clears[c.difficulty] = 1;
        }
        if (unlock_spells) {
            // 标题符卡练习导航自测：把合计块 attempts[0] 置 1，等价于已在主线见过全部符卡
            for (int id = 0; id < ScoreFile::kSpellRecords; ++id)
                session.scores.blocks[ScoreFile::kAllShotsBlock].spells[id].attempts[0] = 1;
        }

        // 绘制链每帧都跑（与 Application 相同）。draw=<path> 时按 game-draw 口径逐帧落 JSON Lines（帧号 1 起）
        RecordingDevice device;
        session.attach_device(&device);
        if (room_preview) {
            if (session.config_path.empty()) session.load_config();
            if (!session.prepare_room_title()) return fail(session.failure.c_str());
        }
        std::FILE* draw_out = nullptr;
        if (draw_path != nullptr) {
            draw_out = std::fopen(draw_path, "w");
            if (draw_out == nullptr) return fail("cannot open draw output");
        }
        for (int f = 0; f < frames; ++f) {
            session.injected_input = 0;
            for (const Key& k : script) if (k.frame == f) session.injected_input |= k.bits;
            session.pad_buttons = 0;
            for (const PadPress& s : pads) {
                if (s.frame == f && s.button >= 0 && s.button < 32) session.pad_buttons |= 1u << s.button;
            }
            if (wall_clock) session.wall_clock_seconds = f / 60.0;
            std::memset(session.keyboard_state, 0, sizeof(session.keyboard_state));
            for (const auto& [fr, code] : dik_presses)
                if (fr == f && code >= 0 && code < 256) session.keyboard_state[code] = 0x80;
            device.begin_frame();
            const SceneId before = session.supervisor.current;
            if (!session.logic_step()) return fail(session.failure.c_str());
            if (trace_scenes && session.supervisor.current != before)
                std::printf("scene-change frame=%d %d->%d\n", f, int(before), int(session.supervisor.current));
            if (draw_out != nullptr && f + 1 >= draw_from) device.write_frame(draw_out, f + 1);
        }
        if (draw_out != nullptr) std::fclose(draw_out);
        const std::vector<RecordingDevice::QuadSummary> quads = device.quads();
        const Supervisor& sup = session.supervisor;
        const TitleScene& title = session.title;
        const GameGlobals& g = session.globals;
        std::printf("scene=%d boot_frames=%u title_live=%d screen=%d sub=%d cursor=%d difficulty=%d shot=%d season=%d stage=%d mode=%d quit=%d bgm=%u se=%u update_chains=%u draw_chains=%u quads=%zu lives=%d bombs=%d practice_lives=%d\n",
                    int(sup.current), sup.boot_frames, sup.title_menu_live ? 1 : 0, title.screen, title.sub, title.cursor.index,
                    g.difficulty, g.shot, g.season, g.stage, g.mode(), session.quit_requested ? 1 : 0,
                    unsigned(g.bgm_volume), unsigned(g.se_volume),
                    session.chains.update_count(), session.chains.draw_count(), quads.size(), g.lives, g.bombs, g.practice_lives);
        std::printf("spell group=%d list=%d entry=%d shot=%d slots=%d,%d,%d,%d,%d return=%d,%d,%d origin=%d replay_slot=%d\n",
                    title.spell_group, title.spell_list_index, title.spell_entry_index, title.spell_shot_cursor.index,
                    title.spell_slot_ids[0], title.spell_slot_ids[1], title.spell_slot_ids[2], title.spell_slot_ids[3],
                    title.spell_slot_ids[4], g.spell_return_group, g.spell_return_list, g.spell_return_entry,
                    g.title_origin, g.replay_slot);
        std::printf("pad");
        for (int i = 0; i < GameGlobals::kPadButtonCount; ++i) std::printf("%c%d", i ? ',' : ' ', int(g.pad_buttons[i]));
        std::printf("\n");
        {
            const ScoreBlock& b = session.scores.blocks[g.shot + g.shot_aux];
            u32 bgm = 0;
            for (int i = 0; i < ScoreFile::kBgmFlags; ++i) bgm |= session.scores.stats.bgm_heard[i] != 0 ? 1u << i : 0u;
            std::printf("scores play_count=%u play_time=%llu total_time=%llu bgm=%x\n", b.play_count,
                        (unsigned long long)b.play_time, (unsigned long long)session.scores.total_play_time(), bgm);
        }
        for (const TitleScene::Event& e : session.title_events) std::printf("event %s %d\n", e.kind, e.value);
        for (const TitleScene::Event& e : title.events) std::printf("event %s %d\n", e.kind, e.value);
        if (dump_ascii) {
            for (i32 i = 0; i < session.ascii.entry_count(); ++i) {
                const AsciiManager::Entry& e = session.ascii.entry(i);
                std::printf("ascii %.1f %.1f %08x %d [%s]\n", double(e.pos.x), double(e.pos.y), e.color,
                            e.shadow ? 1 : 0, e.text);
            }
        }
        if (dump_text) {
            // 0x459240 实参（逻辑帧入队，harness 不刷像素故累积全部请求）
            for (const TextIntoTextureRequest& r : session.text_into_texture)
                std::printf("text font=%d height=%d x=%d spacing=%d shadow=%d color=%06x outline=%06x rect=%d,%d,%d,%d [%s]\n",
                            r.font, r.height, r.x, r.spacing, r.shadow ? 1 : 0, r.color, r.outline, r.left, r.top,
                            r.right, r.bottom, r.text.c_str());
        }
        for (const RecordingDevice::QuadSummary& q : quads) RecordingDevice::print_quad(q);
        if (session.game_live && session.game.stage) {
            // 场景 7：GameManager / StageManager 状态与关卡背景绘制（0x409f90）
            StageManager& st = *session.game.stage;
            const StageCamera& c = st.camera;
            std::printf("game flags=%x frame=%d game_frame=%d stage_frame=%d std=%s anm=%s objects=%zu instances=%zu faces=%d\n",
                        session.game.flags, session.game.timer.current, g.game_frame, g.stage_frame,
                        session.game.entry ? session.game.entry->std_name : "-", st.std.anm_name.c_str(),
                        st.std.objects.size(), st.std.instances.size(), st.std.face_vm_count);
            std::printf("stage frame=%d ins=%d time=%d rocking=%d pos=%.6g,%.6g,%.6g facing=%.6g,%.6g,%.6g up=%.6g,%.6g,%.6g fov=%.8g fog=%08x,%.6g,%.6g bg=%08x\n",
                        st.frame, st.ins_index, st.timer.current, st.rocking_mode,
                        c.pos.x, c.pos.y, c.pos.z, c.facing.x, c.facing.y, c.facing.z, c.up.x, c.up.y, c.up.z, c.fov,
                        c.fog.color, c.fog.near_, c.fog.far_, st.bg_color);
            // clear = 画面合成开头清场地的颜色（DAT_004c1b0c）；fog_clear = 关卡背景 0x409f90 清场地用的雾色
            u32 field_clear = 0, fog_clear = 0;
            bool first_rect_clear = true;
            for (const RecordingDevice::Op& op : device.ops) {
                if (op.kind != RecordingDevice::OpKind::Clear || !op.has_rect) continue;
                if (first_rect_clear) { field_clear = op.clear_color; first_rect_clear = false; }
                else if ((op.clear_flags & kClearColor) != 0) { fog_clear = op.clear_color; break; }
            }
            size_t stage_quads = 0;
            for (const RecordingDevice::QuadSummary& q : quads) if (q.kind == 'w' && q.texture.slot == 3 + (st.stage_number & 1)) ++stage_quads;
            std::printf("stagepass active=%d clear=%08x fog_clear=%08x quads=%zu drawn_instances=%d culled=%d drawn_quads=%d\n",
                        (st.flags & 1) ? 1 : 0, field_clear, fog_clear, stage_quads, st.drawn_instances, st.culled_instances, st.drawn_quads);
        }
        return 0;
    }
    return fail("unknown command");
}
