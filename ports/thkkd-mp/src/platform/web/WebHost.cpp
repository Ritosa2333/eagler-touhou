#include "WebHost.hpp"
#include "core/frontend/MenuReplayFormat.hpp"
#include "core/shared/ThrowGuard.hpp"
#include "multiplayer/CooperativeState.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <emscripten.h>
#include <filesystem>
#include <fstream>

EM_JS(int, thkkd_platform, (unsigned api, const unsigned* args, unsigned count, const char* const* texts, const unsigned* lengths, unsigned text_count, const unsigned char* bytes, unsigned byte_count), {
    const a = Array.from(HEAPU32.subarray(args >>> 2, (args >>> 2) + count));
    const decoder = Module.thkkdDecoder || (Module.thkkdDecoder = new TextDecoder('gbk'));
    const t = Array.from(HEAPU32.subarray(texts >>> 2, (texts >>> 2) + text_count), (p, i) => {
        const n = HEAPU32[(lengths >>> 2) + i];
        return decoder.decode(HEAPU8.subarray(p, p + n));
    });
    const b = HEAPU8.subarray(bytes, bytes + byte_count);
    return Module.thkkdPlatform.call(api, a, t, b) | 0;
});
EM_JS(void, thkkd_div_handles, (unsigned* output, unsigned count), {
    HEAPU32.set(Module.thkkdPlatform.divHandles.slice(0, count), output >>> 2);
});
EM_JS(void, thkkd_file_saved, (const char* path), {
    Module.thkkdPlatform.onFileSaved?.(UTF8ToString(path));
});
EM_JS(void, thkkd_session_file, (const char* path, const unsigned char* bytes, unsigned count), {
    Module.thkkdPlatform.recordSessionFile?.(UTF8ToString(path), HEAPU8.slice(bytes, bytes + count));
});
EM_JS(int, thkkd_mp_replay_row, (unsigned index, char* out, unsigned capacity), {
    try {
        const text = Module.thkkdPlatform.multiplayerReplay?.row(index) || String();
        const bytes = new TextEncoder().encode(text), count = Math.min(bytes.length, Math.max(0, capacity - 1) | 0);
        HEAPU8.set(bytes.subarray(0, count), out);
        HEAPU8[out + count] = 0;
        return count;
    } catch (error) {
        HEAPU8[out] = 0;
        return -1;
    }
});
EM_JS(int, thkkd_mp_replay_labels, (char* out, unsigned capacity), {
    try {
        const text = Module.thkkdPlatform.multiplayerReplay?.labels() || String();
        const bytes = new TextEncoder().encode(text), count = Math.min(bytes.length, Math.max(0, capacity - 1) | 0);
        HEAPU8.set(bytes.subarray(0, count), out);
        HEAPU8[out + count] = 0;
        return count;
    } catch (error) {
        HEAPU8[out] = 0;
        return -1;
    }
});
EM_JS(int, thkkd_mp_replay_begin_save, (unsigned slot, const char* name), {
    try {
        return Module.thkkdPlatform.multiplayerReplay?.beginSave(slot, UTF8ToString(name)) === true ? 1 : -1;
    } catch (error) {
        return -1;
    }
});
EM_JS(int, thkkd_mp_replay_save_state, (char* out, unsigned capacity), {
    try {
        const state = Module.thkkdPlatform.multiplayerReplay?.saveState?.() || {state: 2, error: 'Multiplayer replay save is unavailable'};
        const bytes = new TextEncoder().encode(state.error || String()), count = Math.min(bytes.length, Math.max(0, capacity - 1) | 0);
        HEAPU8.set(bytes.subarray(0, count), out);
        HEAPU8[out + count] = 0;
        return state.state | 0;
    } catch (error) {
        HEAPU8[out] = 0;
        return 2;
    }
});

namespace kaikeidou {
RenderQueue& shared_render_queue() {
    static RenderQueue q;
    return q;
}
DirectMotionState& shared_direct_motion() {
    static DirectMotionState m;
    return m;
}
DirectMotionState* g_active_direct_motion = &shared_direct_motion();

WebHost::WebHost(GameState& state, bool replay_variant)
    : GamePlatformServices(state, 24, replay_variant),
      render_queue(shared_render_queue()),
      direct_motion(shared_direct_motion()) {
    native_ctx_.queue = &render_queue;
    native_ctx_.host_platform = this;
    native_ctx_.precision = 24;
    g_active_direct_motion = &direct_motion;
}

void sync_web_speeds(std::uint64_t fast_bits, std::uint64_t slow_bits) {
    if (!g_active_direct_motion) return;
    double fast = 0.0, slow = 0.0;
    std::memcpy(&fast, &fast_bits, 8);
    std::memcpy(&slow, &slow_bits, 8);
    if (std::isfinite(fast) && fast > 0.0) g_active_direct_motion->buf.fast_speed = fast;
    if (std::isfinite(slow) && slow > 0.0) g_active_direct_motion->buf.slow_speed = slow;
}

bool apply_web_movement(std::uint64_t& x, std::uint64_t& y, std::uint64_t old_x, std::uint64_t old_y,
                        std::uint64_t speed, std::uint32_t state, std::uint32_t frame,
                        std::uint32_t cursor, bool replay) {
    (void)frame;
    if (!g_active_direct_motion) return false;
    auto real = [](std::uint64_t bits) {
        double value;
        std::memcpy(&value, &bits, 8);
        return value;
    };
    double rx = 0.0, ry = 0.0;
    if (!g_active_direct_motion->compute_motion(
            real(x), real(y), real(old_x), real(old_y), real(speed),
            state, cursor, replay, rx, ry)) {
        return false;
    }
    if (!std::isfinite(rx) || !std::isfinite(ry))
        THKKD_THROW((std::runtime_error("Invalid extended movement")));
    for (unsigned i = 0; i < 2; ++i) {
        std::uint64_t bits;
        const double src = (i == 0) ? rx : ry;
        std::memcpy(&bits, &src, 8);
        auto value = binary_float::binary64(bits);
        value = binary_float::rounded(value, 0, 24);
        const auto rounded = binary_float::to_binary64(value);
        if (i == 0) x = rounded;
        else y = rounded;
    }
    g_active_direct_motion->record_motion(real(x), real(y), cursor, replay);
    return true;
}

namespace {
using U = std::uint32_t;
using Bytes = std::vector<std::uint8_t>;
constexpr char kReplayExtMagic[8] = {'T', 'H', 'K', 'K', 'D', 'M', '1', '\0'};
Bytes word(U n) { Bytes b(4); std::memcpy(b.data(), &n, 4); return b; }
U read_le32(const std::uint8_t* p) { U v; std::memcpy(&v, p, 4); return v; }
void write_le32(std::uint8_t* p, U v) { std::memcpy(p, &v, 4); }
double read_le64(const std::uint8_t* p) { double v; std::memcpy(&v, p, 8); return v; }
void write_le64(std::uint8_t* p, double v) { std::memcpy(p, &v, 8); }
bool ends_with_rpy(const std::string& path) {
    if (path.size() < 4) return false;
    const auto* e = path.data() + path.size() - 4;
    return e[0] == '.' && (e[1] == 'r' || e[1] == 'R') && (e[2] == 'p' || e[2] == 'P') && (e[3] == 'y' || e[3] == 'Y');
}
void append_replay_extension(const std::string& path, const DirectMotionState& dm) {
    if (!ends_with_rpy(path) || dm.recorded_entries.empty()) return;
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in.is_open()) return;
    const auto end_pos = in.tellg();
    if (end_pos < 63) return;
    const auto total = static_cast<std::size_t>(end_pos);
    Bytes data(total);
    in.seekg(0, std::ios::beg);
    if (!in.read(reinterpret_cast<char*>(data.data()), std::streamsize(total))) return;
    in.close();
    const U native_count = read_le32(data.data() + total - 62 + 20);
    if (native_count == 0 || std::size_t(native_count) + 62 != total) return;
    std::vector<ReplayMotionEntry> entries;
    entries.reserve(dm.recorded_entries.size());
    for (const auto& e : dm.recorded_entries) {
        if (e.cursor < native_count && std::isfinite(e.x) && std::isfinite(e.y)) entries.push_back(e);
    }
    if (entries.empty()) return;
    std::sort(entries.begin(), entries.end(), [](const ReplayMotionEntry& a, const ReplayMotionEntry& b) {
        return a.cursor < b.cursor;
    });
    std::size_t write_idx = 0;
    for (std::size_t i = 0; i < entries.size(); ++i) {
        if (write_idx > 0 && entries[write_idx - 1].cursor == entries[i].cursor) entries[write_idx - 1] = entries[i];
        else entries[write_idx++] = entries[i];
    }
    entries.resize(write_idx);

    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out.is_open()) return;
    out.write(reinterpret_cast<const char*>(data.data()), std::streamsize(native_count));
    std::uint8_t header[20]{};
    std::memcpy(header, kReplayExtMagic, 8);
    write_le32(header + 8, 1u);
    write_le32(header + 12, dm.buf.unlimited_used ? 1u : 0u);
    write_le32(header + 16, U(entries.size()));
    out.write(reinterpret_cast<const char*>(header), 20);
    Bytes payload(entries.size() * 20);
    for (std::size_t i = 0; i < entries.size(); ++i) {
        auto* dst = payload.data() + i * 20;
        write_le32(dst, entries[i].cursor);
        write_le64(dst + 4, entries[i].x);
        write_le64(dst + 12, entries[i].y);
    }
    out.write(reinterpret_cast<const char*>(payload.data()), std::streamsize(payload.size()));
    out.write(reinterpret_cast<const char*>(data.data() + native_count), 62);
}
void load_replay_extension(std::fstream& file, DirectMotionState& dm) {
    dm.replay_entries.clear();
    dm.buf.replay_has_motion = 0;
    file.clear();
    file.seekg(0, std::ios::end);
    const auto end_pos = file.tellg();
    if (end_pos >= 63) {
        const auto total = static_cast<std::uint64_t>(end_pos);
        std::uint8_t trailer[62]{};
        file.seekg(static_cast<std::streamoff>(total - 62), std::ios::beg);
        if (file.read(reinterpret_cast<char*>(trailer), 62)) {
            const std::uint64_t native_count = read_le32(trailer + 20);
            if (native_count >= 1 && native_count + 20 + 62 <= total && total - 62 > native_count) {
                file.seekg(static_cast<std::streamoff>(native_count), std::ios::beg);
                std::uint8_t header[20]{};
                if (file.read(reinterpret_cast<char*>(header), 20) &&
                    std::memcmp(header, kReplayExtMagic, 8) == 0 &&
                    read_le32(header + 8) == 1u) {
                    const std::uint64_t motion_count = read_le32(header + 16);
                    if (native_count + 20 + motion_count * 20 + 62 == total && motion_count <= 2000000) {
                        Bytes payload(static_cast<std::size_t>(motion_count * 20));
                        if (motion_count == 0 || file.read(reinterpret_cast<char*>(payload.data()), std::streamsize(payload.size()))) {
                            dm.replay_entries.reserve(static_cast<std::size_t>(motion_count));
                            for (std::uint64_t i = 0; i < motion_count; ++i) {
                                const auto* src = payload.data() + i * 20;
                                const U cursor = read_le32(src);
                                const double x = read_le64(src + 4);
                                const double y = read_le64(src + 12);
                                if (cursor < native_count && std::isfinite(x) && std::isfinite(y)) {
                                    dm.replay_entries.push_back({cursor, x, y});
                                }
                            }
                            std::sort(dm.replay_entries.begin(), dm.replay_entries.end(),
                                [](const ReplayMotionEntry& a, const ReplayMotionEntry& b) { return a.cursor < b.cursor; });
                            dm.buf.replay_has_motion = dm.replay_entries.empty() ? 0 : 1;
                        }
                    }
                }
            }
        }
    }
    file.clear();
    file.seekg(0, std::ios::beg);
    file.seekp(0, std::ios::beg);
}
bool drawing(U n) {
    switch (n) {
    case 0x404830: case 0x4048a0: case 0x40dd90: case 0x41bb70:
    case 0x41c3c0: case 0x41c910: case 0x41dd00: case 0x41e460:
    case 0x41e5b0: case 0x41e7b0: case 0x421700: case 0x421760:
    case 0x42d190: case 0x437c90: case 0x437f00: return true;
    default: return false;
    }
}
int browser(const MenuSceneRequest& r) {
    std::vector<const char*> texts;
    std::vector<U> lengths;
    for (auto t : r.texts) { texts.push_back(t.data()); lengths.push_back(U(t.size())); }
    return thkkd_platform(U(r.api), r.words.data(), U(r.words.size()),
                          texts.data(), lengths.data(), U(texts.size()),
                          r.bytes.data(), U(r.bytes.size()));
}
double decode_f64(U lo, U hi) noexcept {
    const std::uint64_t bits = std::uint64_t(lo) | (std::uint64_t(hi) << 32);
    double v;
    std::memcpy(&v, &bits, 8);
    return v;
}
float decode_f32(U bits) noexcept {
    float v;
    std::memcpy(&v, &bits, 4);
    return v;
}
int decode_i32(U bits) noexcept {
    return static_cast<int>(static_cast<std::int32_t>(bits));
}
} // namespace

std::string WebHost::data_path(std::string_view name) const {
    std::string normalized(name);
    std::replace(normalized.begin(), normalized.end(), '\\', '/');
    auto p = std::filesystem::path(normalized).lexically_normal();
    if (p.is_absolute()) THKKD_THROW((std::runtime_error("User file path must be relative")));
    for (const auto& part : p)
        if (part == "..") THKKD_THROW((std::runtime_error("User file path escapes save root")));
    std::filesystem::path resolved = "/savesthkkd-multiplayer";
    for (const auto& part : p) {
        auto next = resolved / part;
        if (!std::filesystem::exists(next) && std::filesystem::is_directory(resolved)) {
            auto folded = [](std::string text) {
                for (auto& c : text) if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
                return text;
            };
            const auto wanted = folded(part.string());
            for (const auto& entry : std::filesystem::directory_iterator(resolved)) {
                if (folded(entry.path().filename().string()) == wanted) { next = entry.path(); break; }
            }
        }
        resolved = next;
    }
    return resolved.string();
}

bool WebHost::try_memory_string(U address, std::string& text) const {
    text.clear();
    if (!memory) return false;
    for (U i = 0; i < 16384; ++i) {
        std::uint8_t c = 0;
        if (!memory->try_byte(address + i, c)) return false;
        if (!c) return true;
        text.push_back(char(c));
    }
    return false;
}

std::string WebHost::memory_string(U address) const {
    std::string text;
    if (!try_memory_string(address, text))
        THKKD_THROW((std::runtime_error("Unterminated game string")));
    return text;
}

void WebHost::draw_player_layer(unsigned entry) {
    if (!multiplayer_state) return;
    const auto& state = *multiplayer_state;
    const auto saved_ctx = native_ctx_.reg;
    const auto saved_fp = native_ctx_.floating_stack;
    const auto saved_ss = native_ctx_.stack_size;
    const auto saved_ctrl = native_ctx_.control;
    const auto saved_fst = native_ctx_.fstatus;
    const bool z = native_ctx_.z, s = native_ctx_.s, o = native_ctx_.o, c = native_ctx_.c, p = native_ctx_.p;
    const float old_seat_alpha = render_queue.seat_alpha;

    auto apply_seat = [&](unsigned index) {
        if (index == state.config.host) {
            native_ctx_.patch_bytes(0xa8cd68u, world_.player.data.data(), 240);
            native_ctx_.patch_bytes(0xa74f70u, world_.options.options.data(), 2240);
            native_ctx_.patch_bytes(0xa87be0u, world_.shots.common.data(), 480);
            native_ctx_.patch_bytes(0xa79090u, world_.shots.weapon.data(), 4480);
            native_ctx_.patch_bytes(0xa72248u, world_.bombs.bombs.data(), 3360);
            const U ch = world_.lifecycle.character, wp = world_.options_context.weapon;
            native_ctx_.patch_bytes(0xa74c0cu, &ch, 4);
            native_ctx_.patch_bytes(0xa7e614u, &wp, 4);
        } else {
            const auto& seat = state.seats[index];
            native_ctx_.patch_bytes(0xa8cd68u, seat.player.data.data(), 240);
            native_ctx_.patch_bytes(0xa74f70u, seat.options.options.data(), 2240);
            native_ctx_.patch_bytes(0xa87be0u, seat.shots.common.data(), 480);
            native_ctx_.patch_bytes(0xa79090u, seat.shots.weapon.data(), 4480);
            native_ctx_.patch_bytes(0xa72248u, seat.bombs.bombs.data(), 3360);
            const U ch = seat.character(), wp = seat.weapon();
            native_ctx_.patch_bytes(0xa74c0cu, &ch, 4);
            native_ctx_.patch_bytes(0xa7e614u, &wp, 4);
        }
    };

    native_ctx_.seat_bindings = world_.savedata.bindings;
    const bool has_local_seat = local_seat < state.config.count && !state.seats[local_seat].ghost;
    const double local_px = has_local_seat ? MotionTracker::read_f64(state.seats[local_seat].player.data.data() + 0x90) : 0.0;
    const double local_py = has_local_seat ? MotionTracker::read_f64(state.seats[local_seat].player.data.data() + 0x98) : 0.0;
    for (unsigned pass = 0; pass < state.config.count; ++pass) {
        const auto index = (state.config.host + 1u + pass) % state.config.count;
        const auto& seat = state.seats[index];
        native_ctx_.reg = saved_ctx;
        native_ctx_.floating_stack = saved_fp;
        native_ctx_.stack_size = saved_ss;
        native_ctx_.control = saved_ctrl;
        native_ctx_.fstatus = saved_fst;
        native_ctx_.z = z; native_ctx_.s = s; native_ctx_.o = o; native_ctx_.c = c; native_ctx_.p = p;
        apply_seat(index);
        drawing_seat_ = index;
        native_ctx_.seat_held_override = seat.ghost ? 0 : static_cast<int>(seat.held);
        float seat_alpha = 1.0f;
        if (seat.ghost) {
            seat_alpha = 0.22f;
        } else if (index != local_seat) {
            seat_alpha = 0.50f;
            if (has_local_seat) {
                const double rpx = MotionTracker::read_f64(seat.player.data.data() + 0x90);
                const double rpy = MotionTracker::read_f64(seat.player.data.data() + 0x98);
                const double dist = std::hypot(rpx - local_px, rpy - local_py);
                if (dist <= 50.0) seat_alpha = 0.20f;
                else if (dist < 100.0) seat_alpha = static_cast<float>(0.20 + 0.30 * ((dist - 50.0) / 50.0));
            }
        }
        render_queue.seat_alpha = seat_alpha;
        native_ctx_.push(0);
        switch (entry) {
        case 0x618c30u: native_display_618c30(native_ctx_); break;
        case 0x65cd00u: native_display_65cd00(native_ctx_); break;
        case 0x619a80u: native_display_619a80(native_ctx_); break;
        case 0x65cc50u: native_display_65cc50(native_ctx_); break;
        default: break;
        }
    }
    apply_seat(state.config.host);
    native_ctx_.reg = saved_ctx;
    native_ctx_.floating_stack = saved_fp;
    native_ctx_.stack_size = saved_ss;
    native_ctx_.control = saved_ctrl;
    native_ctx_.fstatus = saved_fst;
    native_ctx_.z = z; native_ctx_.s = s; native_ctx_.o = o; native_ctx_.c = c; native_ctx_.p = p;
    native_ctx_.seat_held_override = -1;
    drawing_seat_ = 0xffffffffu;
    render_queue.seat_alpha = old_seat_alpha;
}

void WebHost::draw_scene(U entry) {
    if (no_render) return;
    if (memory) {
        memory->reconcile();
        native_ctx_.rebind(*memory);
    }
    native_ctx_.precision = precision_;
    const bool old_suppress = suppress_drawing_;
    rendering_snapshot_ = true;
    suppress_drawing_ = false;

    if (multiplayer_state) {
        struct SeatBridge {
            static void call(void* user, std::uint32_t sub_entry) {
                static_cast<WebHost*>(user)->draw_player_layer(sub_entry);
            }
        };
        native_ctx_.seat_layer_cb = &SeatBridge::call;
        native_ctx_.seat_layer_user = this;
    } else {
        native_ctx_.seat_layer_cb = nullptr;
        native_ctx_.seat_layer_user = nullptr;
    }

    if (entry == 0x61d690u) {
        native_present_gameplay(native_ctx_, world_, render_queue, motion_, high_refresh && !multiplayer_state);
    } else {
        native_ctx_.begin_frame();
        native_ctx_.push(0);
        switch (entry) {
        case 0x611db0u: native_display_611db0(native_ctx_); break;
        case 0x6128f0u: native_display_6128f0(native_ctx_); break;
        case 0x618c30u: if (multiplayer_state) draw_player_layer(entry); else native_display_618c30(native_ctx_); break;
        case 0x61d0f0u: native_draw_items(native_ctx_, world_, render_queue, motion_, false); break;
        case 0x619b80u: native_display_619b80(native_ctx_); break;
        case 0x65cd00u: if (multiplayer_state) draw_player_layer(entry); else native_display_65cd00(native_ctx_); break;
        case 0x619a80u: if (multiplayer_state) draw_player_layer(entry); else native_display_619a80(native_ctx_); break;
        case 0x61d450u: native_draw_bullets_smooth(native_ctx_, world_, render_queue, motion_, false); break;
        case 0x612480u: native_display_612480(native_ctx_); break;
        case 0x644bb0u: if (world_.fire.fire_lock != 0u) native_display_644bb0(native_ctx_); break;
        case 0x613560u: native_display_613560(native_ctx_); break;
        case 0x65cc50u: if (multiplayer_state) draw_player_layer(entry); else native_display_65cc50(native_ctx_); break;
        case 0x613250u: native_display_613250(native_ctx_); break;
        case 0x61d180u: native_display_61d180(native_ctx_); break;
        case 0x611ff0u: native_display_611ff0(native_ctx_); break;
        case 0x65c6d0u: native_display_65c6d0(native_ctx_); break;
        default: break;
        }
    }
    native_ctx_.seat_layer_cb = nullptr;
    native_ctx_.seat_layer_user = nullptr;
    rendering_snapshot_ = false;
    suppress_drawing_ = old_suppress;
}

void WebHost::present_gameplay() {
    if (!no_render) draw_scene(0x61d690u);
    suppress_drawing_ = true;
}

MenuScenePlatformResult WebHost::invoke(const MenuSceneRequest& r, MenuReplayFormatMemory* local) {
    U api = U(r.api);
    const auto& a = r.words;
    auto arg = [&](unsigned i) { return a[i]; };
    MenuScenePlatformResult out{0, world_.frame.registers.ecx, world_.frame.registers.edx, {}, {}};
    if ((suppress_drawing_ || no_render) && drawing(api)) return out;
    if (rendering_snapshot_ && (api == 0x43e010 || api == 0x43e0d0 || api == 0x43fd40 ||
                                api == 0x440240 || api == 0x4425f0 || api == 0x4434d0)) return out;
    switch (api) {
    case 0x443e20: out.eax = exiting ? U(-1) : 0; break;
    case 0x443db0: break;
    case 0x41b8e0:
        suppress_drawing_ = false;
        if (!no_render) {
            render_queue.begin_frame();
            render_queue.mp_view_active = (multiplayer_state != nullptr && !local_results);
        }
        out.eax = 0;
        break;
    case 0x40e6b0:
        if (!no_render) {
            const auto saved = render_queue.save_state();
            if (multiplayer_state && !local_results) {
                const auto& state = *multiplayer_state;
                render_queue.mp_hud_drawing = true;
                render_queue.set_blend(1, 255);
                render_queue.set_bright(255, 255, 255);
                render_queue.seat_alpha = 1.0f;
                render_queue.set_area(416, 86, 640, 464);
                render_queue.clear_motion();
                if (render_queue.hud_bg_handle) {
                    render_queue.draw_modi_graph_f(416.0f, 0.0f, 640.0f, 0.0f, 640.0f, 480.0f, 416.0f, 480.0f, render_queue.hud_bg_handle, 0);
                }
                U hud_font = 0, small_font = 0;
                if (memory) {
                    hud_font = memory->word(0xa74bb8u);
                    small_font = memory->word(0xa74bbcu);
                }
                const int count = static_cast<int>(state.config.count);
                const int spacing = (count == 3) ? 112 : 150;
                for (int i = 0; i < count; ++i) {
                    const auto& seat = state.seats[i];
                    const bool is_local = static_cast<unsigned>(i) == local_seat;
                    const int base = 88 + i * spacing;
                    char pbuf[16];
                    const int plen = std::snprintf(pbuf, sizeof(pbuf), "%dP", i + 1);
                    render_queue.draw_string(596, base - 2, pbuf, static_cast<std::size_t>(plen), is_local ? 0xf0f0f0u : 0xb0b0b0u, render_queue.mp_label_font, 0u, 0u);
                    render_queue.draw_string(430, base + 14, "Player", 6, 0xf0f0f0u, render_queue.mp_title_font, 0u, 0u);
                    render_queue.draw_string(440, base + 46, "Spell", 5, 0xf0f0f0u, render_queue.mp_title_font, 0u, 0u);
                    render_queue.draw_string(440, base + 78, "Power", 5, 0xf0f0f0u, render_queue.mp_title_font, 0u, 0u);
                    if (state.config.challenge) {
                        char mbuf[16];
                        const int mlen = std::snprintf(mbuf, sizeof(mbuf), "%u", seat.misses);
                        render_queue.draw_string(520, base + 13, mbuf, static_cast<std::size_t>(mlen), 0xf0f0f0u, hud_font, 0u, 0u);
                    } else {
                        const int lives = static_cast<std::int32_t>(seat.player.word(0x14));
                        const int bombs = static_cast<int>(seat.player.word(0x18));
                        if (render_queue.star_life_handle) {
                            for (int st = 0; st < lives; ++st) render_queue.draw_graph(520 + 12 * st, base + 18, render_queue.star_life_handle, 1);
                        }
                        if (render_queue.star_bomb_handle) {
                            for (int st = 0; st < bombs; ++st) render_queue.draw_graph(520 + 12 * st, base + 50, render_queue.star_bomb_handle, 1);
                        }
                    }
                    const unsigned power = seat.player.word(8);
                    char pw1[16], pw2[16];
                    const int n1 = std::snprintf(pw1, sizeof(pw1), "%u.", power / 100u);
                    const int n2 = std::snprintf(pw2, sizeof(pw2), "%02u", power % 100u);
                    render_queue.draw_string(520, base + 77, pw1, static_cast<std::size_t>(n1), 0xf0f0f0u, hud_font, 0u, 0u);
                    render_queue.draw_string(542, base + 80, pw2, static_cast<std::size_t>(n2), 0xf0f0f0u, small_font, 0u, 0u);
                }
                char gbuf[24];
                const int glen = std::snprintf(gbuf, sizeof(gbuf), "%u", state.team.graze);
                render_queue.draw_string(440, 428, "Graze", 5, 0xf0f0f0u, render_queue.mp_title_font, 0u, 0u);
                render_queue.draw_string(520, 428, gbuf, static_cast<std::size_t>(glen), 0xf0f0f0u, hud_font, 0u, 0u);
                render_queue.mp_hud_drawing = false;

                if (local_seat < state.config.count) {
                    const auto& seat = state.seats[local_seat];
                    if ((always_hitbox || (seat.held & 64u)) && !seat.ghost && seat.player.word(0) != 1u) {
                        const double spx = MotionTracker::read_f64(seat.player.data.data() + 0x90);
                        const double spy = MotionTracker::read_f64(seat.player.data.data() + 0x98);
                        render_queue.set_area(32, 16, 416, 464);
                        render_queue.draw_rota_graph_f(static_cast<float>(spx + 32.0), static_cast<float>(spy + 16.0), 1.0, 0.0, world_.gameplay.slow_graph, 1, 0);
                    }
                }
            } else if (!local_results && always_hitbox && world_.menu.outer_scene == 100u && world_.lifecycle.scene == 0u &&
                       world_.player.word(0) != 1u) {
                const U slow_bind = world_.gameplay.slow_binding;
                const std::int32_t slow_val = slow_bind < world_.scene.logical_input.size()
                    ? static_cast<std::int32_t>(world_.scene.logical_input[slow_bind]) : 0;
                if (slow_val <= 0) {
                    const double px = MotionTracker::read_f64(world_.player.data.data() + 0x90);
                    const double py = MotionTracker::read_f64(world_.player.data.data() + 0x98);
                    const double sx = MotionTracker::read_f64(world_.shake.data.data() + 0x18);
                    const double sy = MotionTracker::read_f64(world_.shake.data.data() + 0x10);
                    render_queue.set_blend(1, 255);
                    render_queue.set_bright(255, 255, 255);
                    render_queue.seat_alpha = 1.0f;
                    render_queue.set_area(32, 16, 416, 464);
                    if (high_refresh && motion_.player.valid) {
                        render_queue.set_motion(static_cast<float>(px - motion_.player.x), static_cast<float>(py - motion_.player.y));
                    } else {
                        render_queue.clear_motion();
                    }
                    render_queue.draw_rota_graph_f(static_cast<float>(px + 32.0 + sx), static_cast<float>(py + 16.0 + sy), 1.0, 0.0, world_.gameplay.slow_graph, 1, 0);
                    render_queue.clear_motion();
                }
            }
            render_queue.restore_state(saved);
            render_queue.header.high_refresh = (high_refresh && !multiplayer_state) ? 1u : 0u;
            render_queue.end_frame();
        }
        ++frames;
        out.eax = 0;
        break;
    case 0x404830: render_queue.set_blend(decode_i32(arg(0)), decode_i32(arg(1))); break;
    case 0x4048a0: render_queue.set_bright(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2))); break;
    case 0x40dd90: render_queue.set_area(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2)), decode_i32(arg(3))); break;
    case 0x40a9a0: {
        float m[16];
        for (unsigned i = 0; i < 16 && i < a.size(); ++i) m[i] = decode_f32(arg(i));
        render_queue.set_viewport(m);
        break;
    }
    case 0x41bb70: render_queue.draw_graph(decode_i32(arg(0)), decode_i32(arg(1)), arg(2), decode_i32(arg(3))); break;
    case 0x41c3c0: render_queue.draw_rota_graph(decode_i32(arg(0)), decode_i32(arg(1)), decode_f64(arg(2), arg(3)), decode_f64(arg(4), arg(5)), arg(6), decode_i32(arg(7)), decode_i32(arg(8))); break;
    case 0x41c910: render_queue.draw_rota_graph_f(decode_f32(arg(0)), decode_f32(arg(1)), decode_f64(arg(2), arg(3)), decode_f64(arg(4), arg(5)), arg(6), decode_i32(arg(7)), decode_i32(arg(8))); break;
    case 0x421700: render_queue.draw_modi_graph_f(decode_f32(arg(0)), decode_f32(arg(1)), decode_f32(arg(2)), decode_f32(arg(3)), decode_f32(arg(4)), decode_f32(arg(5)), decode_f32(arg(6)), decode_f32(arg(7)), arg(8), decode_i32(arg(9))); break;
    case 0x421760: render_queue.draw_box(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2)), decode_i32(arg(3)), arg(4), decode_i32(arg(5))); break;
    case 0x41e7b0: render_queue.draw_pixel(decode_i32(arg(0)), decode_i32(arg(1)), arg(2)); break;
    case 0x41e460: render_queue.draw_circle(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2)), arg(3), a.size() < 5 || arg(4) != 0); break;
    case 0x41e5b0: render_queue.draw_triangle(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2)), decode_i32(arg(3)), decode_i32(arg(4)), decode_i32(arg(5)), arg(6), decode_i32(arg(7))); break;
    case 0x42d190: render_queue.draw_line(decode_i32(arg(0)), decode_i32(arg(1)), decode_i32(arg(2)), decode_i32(arg(3)), arg(4), arg(5) ? decode_i32(arg(5)) : 1); break;
    case 0x41dd00: render_queue.draw_polygon_3d(r.bytes.data(), arg(1), arg(2), decode_i32(arg(3))); break;
    case 0x437c90:
        if (!r.texts.empty()) {
            render_queue.draw_string(decode_i32(arg(0)), decode_i32(arg(1)),
                                     r.texts[0].data(), r.texts[0].size(),
                                     arg(2), arg(3), arg(4), arg(5));
        }
        break;
    case 0x43d9f0:
        out.bytes.resize(256);
        if (virtual_input) std::copy(virtual_keys.begin(), virtual_keys.end(), out.bytes.begin());
        else std::memcpy(out.bytes.data(), direct_motion.buf.keys.data(), 256);
        break;
    case 0x43da40:
        out.eax = virtual_input ? 0 : direct_motion.buf.pad_state;
        break;
    case 0x437fd0: out.eax = U(std::uint64_t(frames) * 1000 / 60); break;
    case 0x69722c: break;
    case 0x443d40: out.eax = 1; break;
    case 0x4049a0: out.eax = (arg(0) << 16) | (arg(1) << 8) | arg(2); break;
    case 0x43c2c0: {
        out.eax = browser(r);
        std::vector<U> handles(arg(0));
        thkkd_div_handles(handles.data(), U(handles.size()));
        Bytes bytes(handles.size() * 4);
        std::memcpy(bytes.data(), handles.data(), bytes.size());
        out.writes.push_back({arg(5), std::move(bytes)});
        break;
    }
    case 0x432c20: out.eax = browser(r); out.writes.push_back({0x8b63f4, word(out.eax)}); break;
    case 0x4331b0: render_queue.set_default_font_size(decode_i32(arg(0))); out.eax = browser(r); break;
    case 0x437f00: {
        std::string formatted;
        const auto format = r.texts[0];
        unsigned argument = 3, text_argument = 1;
        for (std::size_t i = 0; i < format.size(); ++i) {
            if (format[i] != '%') { formatted += format[i]; continue; }
            if (i + 1 < format.size() && format[i + 1] == '%') { formatted += '%'; ++i; continue; }
            auto start = i;
            while (++i < format.size() && std::string("diuxXofFeEgGsc").find(format[i]) == std::string::npos) {}
            if (i == format.size()) THKKD_THROW((std::runtime_error("Incomplete display format")));
            std::string spec(format.substr(start, i - start + 1));
            char buffer[4096]{};
            if (format[i] == 's') {
                std::string value;
                if (text_argument < r.texts.size()) { value = std::string(r.texts[text_argument++]); ++argument; }
                else value = memory_string(arg(argument++));
                std::snprintf(buffer, sizeof(buffer), spec.c_str(), value.c_str());
            } else if (std::string("fFeEgG").find(format[i]) != std::string::npos) {
                const auto v = decode_f64(arg(argument), arg(argument + 1));
                argument += 2;
                std::snprintf(buffer, sizeof(buffer), spec.c_str(), v);
            } else {
                std::snprintf(buffer, sizeof(buffer), spec.c_str(), arg(argument++));
            }
            formatted += buffer;
        }
        render_queue.draw_string(decode_i32(arg(0)), decode_i32(arg(1)),
                                 formatted.data(), formatted.size(),
                                 arg(2), world_.scene.default_font, 0, 0);
        out.eax = 0;
        break;
    }
    case 0x455740:
        if (!local) THKKD_THROW((std::runtime_error("Formatting requires argument memory")));
        out.eax = format_menu_replay_integer(*local, {arg(0), arg(1), arg(2), arg(3)});
        break;
    case 0x697128: out.eax = next_allocation_; next_allocation_ += 0x110000; break;
    case 0x69712c: out.eax = 0; break;
    case 0x697044: {
        if (arg(0) == 0) { out.eax = U(-1); break; }
        std::string name;
        if (!try_memory_string(arg(0), name)) { out.eax = U(-1); break; }
        if (!replay_override.empty() && memory->word(0xb4310c) != 0 && arg(4) == 3) name = replay_override;
        auto path = data_path(name);
        std::filesystem::create_directories(std::filesystem::path(path).parent_path());
        auto mode = std::ios::binary | std::ios::in;
        if (arg(1) & 0x40000000u) mode |= std::ios::out;
        if (arg(4) == 2) mode |= std::ios::trunc;
        std::fstream f(path, mode);
        if (!f) { out.eax = U(-1); break; }
        if (memory && memory->word(0xb4310c) != 0 && arg(4) == 3) {
            load_replay_extension(f, direct_motion);
        }
        out.eax = ++next_handle_;
        files_.emplace(out.eax, std::move(f));
        if (arg(4) == 2) recording_paths_[out.eax] = path;
        break;
    }
    case 0x697048: {
        auto it = files_.find(arg(0));
        if (it == files_.end()) { out.eax = U(-1); break; }
        auto& f = it->second;
        f.clear();
        auto mode = arg(3) == 2 ? std::ios::end : arg(3) == 1 ? std::ios::cur : std::ios::beg;
        f.seekg(std::int32_t(arg(1)), mode);
        f.seekp(std::int32_t(arg(1)), mode);
        out.eax = U(f.tellg());
        break;
    }
    case 0x6970e0: {
        auto it = files_.find(arg(0));
        U count = 0;
        if (it != files_.end()) {
            Bytes bytes(arg(2));
            it->second.read(reinterpret_cast<char*>(bytes.data()), bytes.size());
            count = U(it->second.gcount());
            bytes.resize(count);
            out.writes.push_back({arg(1), std::move(bytes)});
            out.eax = 1;
        }
        out.writes.push_back({arg(3), word(count)});
        break;
    }
    case 0x697040: {
        auto it = files_.find(arg(0));
        U count = 0;
        if (it != files_.end()) {
            auto bytes = memory->read(arg(1), arg(2));
            it->second.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
            if (it->second) { count = arg(2); out.eax = 1; }
        }
        out.writes.push_back({arg(3), word(count)});
        break;
    }
    case 0x6971fc: {
        out.eax = files_.erase(arg(0)) ? 1 : 0;
        auto found = recording_paths_.find(arg(0));
        if (found != recording_paths_.end()) {
            append_replay_extension(found->second, direct_motion);
            thkkd_file_saved(found->second.c_str());
            recording_paths_.erase(found);
        }
        break;
    }
    case 0x438f70: break;
    case 0x656c70: out.eax = U(input_count(arg(0))); break;
    default:
        if (api >= 0x600000 && api < 0x690000) draw_scene(api);
        else out.eax = browser(r);
        break;
    }
    return out;
}

ApplicationStartupPlatformResult WebHost::invoke(const ApplicationStartupRequest& r) {
    ApplicationStartupPlatformResult out;
    const auto& a = r.words;
    if (virtual_input && (r.api == 0x4f4572 || r.api == 0x4f4366 || r.api == 0x4f4257 || r.api == 0x4f4600)) return out;
    switch (r.api) {
    case 0x4f4572: {
        auto path = data_path(r.texts[0]);
        const bool writing = r.texts[1].find('w') != std::string::npos;
        auto mode = writing ? std::ios::out | std::ios::trunc : std::ios::in;
        std::fstream f(path, mode | std::ios::binary);
        if (f) {
            out.eax = ++next_handle_;
            config_files_.emplace(out.eax, std::move(f));
            if (writing) config_write_paths_[out.eax] = path;
        }
        break;
    }
    case 0x4f4366: {
        auto it = config_files_.find(a[2]);
        if (it == config_files_.end()) break;
        Bytes bytes;
        char c;
        while (bytes.size() + 1 < a[1] && it->second.get(c)) {
            bytes.push_back(std::uint8_t(c));
            if (c == '\n') break;
        }
        if (!bytes.empty()) {
            bytes.push_back(0);
            out.writes.push_back({a[0], std::move(bytes)});
            out.eax = a[0];
        }
        break;
    }
    case 0x4f4257: {
        auto it = config_files_.find(a[1]);
        if (it != config_files_.end()) it->second << r.texts[0];
        break;
    }
    case 0x4f4600: {
        const auto handle = a[0];
        config_files_.erase(handle);
        const auto found = config_write_paths_.find(handle);
        if (found != config_write_paths_.end()) {
            thkkd_file_saved(found->second.c_str());
            config_write_paths_.erase(found);
        }
        break;
    }
    default: {
        std::vector<std::string_view> views(r.texts.begin(), r.texts.end());
        auto m = invoke(MenuSceneRequest{static_cast<MenuSceneApi>(r.api), r.words, std::move(views), {}}, nullptr);
        out.eax = m.eax;
        for (auto& w : m.writes) out.writes.push_back({w.address, std::move(w.bytes)});
        break;
    }
    }
    return out;
}

bool WebHost::open(std::string_view name, bool writing) {
    close();
    auto path = data_path(name);
    if (virtual_input) {
        if (writing) { save_write_path_ = path; session_save_bytes_.clear(); }
        return writing;
    }
    if (writing) std::filesystem::create_directories(std::filesystem::path(path).parent_path());
    save_file_.open(path, std::ios::binary | (writing ? std::ios::out | std::ios::trunc : std::ios::in));
    if (save_file_ && writing) save_write_path_ = path;
    return bool(save_file_);
}

std::size_t WebHost::read(std::uint8_t* data, std::size_t n) {
    save_file_.read(reinterpret_cast<char*>(data), n);
    return std::size_t(save_file_.gcount());
}

void WebHost::write(const std::uint8_t* data, std::size_t n) {
    if (virtual_input) {
        session_save_bytes_.insert(session_save_bytes_.end(), data, data + n);
        return;
    }
    save_file_.write(reinterpret_cast<const char*>(data), n);
    if (!save_file_) THKKD_THROW((std::runtime_error("Cannot write save data")));
}

void WebHost::close() {
    if (save_file_.is_open()) save_file_.close();
    save_file_.clear();
    if (!save_write_path_.empty()) {
        auto path = std::move(save_write_path_);
        save_write_path_.clear();
        if (virtual_input) {
            thkkd_session_file(path.c_str(), session_save_bytes_.data(), U(session_save_bytes_.size()));
            session_save_bytes_.clear();
        } else {
            thkkd_file_saved(path.c_str());
        }
    }
}

namespace {
std::vector<std::string> tab_fields(const char* text, int size) {
    std::vector<std::string> fields;
    std::string current;
    for (int i = 0; i < size; ++i) {
        if (text[i] == '\t') { fields.push_back(current); current.clear(); }
        else current.push_back(text[i]);
    }
    fields.push_back(current);
    return fields;
}
std::string narrow_field(const std::vector<std::string>& fields, std::size_t index) {
    return index < fields.size() ? fields[index] : std::string{};
}
} // namespace

std::vector<MultiplayerReplayRow> WebHost::rows() {
    if (!multiplayer_replay_rows_loaded) {
        multiplayer_replay_rows_.clear();
        for (unsigned index = 0; index < 13; ++index) {
            std::array<char, 512> buffer{};
            const auto size = thkkd_mp_replay_row(index, buffer.data(), unsigned(buffer.size()));
            if (size <= 0) break;
            const auto fields = tab_fields(buffer.data(), size);
            MultiplayerReplayRow row;
            row.usable = narrow_field(fields, 1) == "1";
            row.name = narrow_field(fields, 2);
            row.players = narrow_field(fields, 3);
            row.characters = narrow_field(fields, 4);
            row.difficulty = narrow_field(fields, 5);
            row.frames = narrow_field(fields, 6);
            row.ending = narrow_field(fields, 7);
            multiplayer_replay_rows_.push_back(std::move(row));
        }
        multiplayer_replay_rows_loaded = true;
    }
    return multiplayer_replay_rows_;
}

bool WebHost::labels(std::string& characters, std::string& difficulty) {
    std::array<char, 256> buffer{};
    const auto size = thkkd_mp_replay_labels(buffer.data(), unsigned(buffer.size()));
    if (size <= 0) return false;
    const auto fields = tab_fields(buffer.data(), size);
    characters = narrow_field(fields, 0);
    difficulty = narrow_field(fields, 1);
    return true;
}

bool WebHost::begin_save(std::uint32_t slot, const std::string& name, std::string& error) {
    multiplayer_replay_rows_loaded = false;
    if (thkkd_mp_replay_begin_save(slot, name.c_str()) == 1) return true;
    error = "Multiplayer replay save could not start";
    return false;
}

std::uint32_t WebHost::save_state(std::string& error) {
    std::array<char, 256> buffer{};
    const auto state = thkkd_mp_replay_save_state(buffer.data(), unsigned(buffer.size()));
    error.assign(buffer.data());
    return std::uint32_t(state);
}
} // namespace kaikeidou
