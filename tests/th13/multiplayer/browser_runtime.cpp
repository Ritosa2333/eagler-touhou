#include "../../../ports/th13-mp/web/cpp/sdl/BrowserRuntime.cpp"

namespace th13::multiplayer::detail {
std::string mp_base64_encode(const std::uint8_t* data, std::size_t size) {
    static const char kDigits[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve((size + 2) / 3 * 4);
    for (std::size_t at = 0; at < size; at += 3) {
        const std::uint32_t b0 = data[at];
        const std::uint32_t b1 = at + 1 < size ? data[at + 1] : 0;
        const std::uint32_t b2 = at + 2 < size ? data[at + 2] : 0;
        out.push_back(kDigits[b0 >> 2]);
        out.push_back(kDigits[(b0 & 3) << 4 | b1 >> 4]);
        out.push_back(at + 1 < size ? kDigits[(b1 & 15) << 2 | b2 >> 6] : '=');
        out.push_back(at + 2 < size ? kDigits[b2 & 63] : '=');
    }
    return out;
}
std::vector<std::uint8_t> mp_base64_decode(const char* text) {
    static const auto value = [](char c) -> int {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        if (c == '+') return 62;
        if (c == '/') return 63;
        return -1;
    };
    std::vector<std::uint8_t> out;
    if (!text) return out;
    int buffer = 0, bits = 0;
    for (const char* p = text; *p; ++p) {
        if (*p == '=' || *p == '\n' || *p == '\r') continue;
        const int digit = value(*p);
        if (digit < 0) {
            out.clear();
            return out;
        }
        buffer = buffer << 6 | digit;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(std::uint8_t(buffer >> bits));
        }
    }
    return out;
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int th13_debug_mp_seat_input(int seat, unsigned held) {
    using namespace th13::sdl;
    if (!app || !app->run || seat <= 0 || seat >= int(app->run->battle.seat_inputs.size())) return 0;
    app->run->battle.seat_inputs[size_t(seat)].update(held);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_trance_slot(int value) {
    using namespace th13::sdl;
    if (!app || !app->run) return -1;
    auto& progress = app->run->battle.sim.session ? *app->run->battle.sim.session : app->progress;
    if (value >= 0) progress.ending_points = value;
    return progress.ending_points;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_configure(const char* words_json) {
    using namespace th13::sdl;
    if (!words_json) return 0;
    std::vector<unsigned> words;
    const char* p = words_json;
    while (*p) {
        while (*p == ' ' || *p == ',' || *p == '[' || *p == ']')
            ++p;
        if (!*p) break;
        char* end = nullptr;
        const unsigned long value = std::strtoul(p, &end, 10);
        if (end == p) return 0;
        words.push_back(unsigned(value));
        p = end;
    }
    if (!th13::multiplayer::session.Configure(words.data(), words.size())) return 0;
    th13::sdl::reset_mp_accumulator();
    if (app && app->run && app->mp_seat_count >= 2) {
        th13::multiplayer::session.capture_host = [] { return app->capture_multiplayer_host(); };
        th13::multiplayer::session.TryBindWorld(&app->run->battle, &app->visual, app->run->presentation.get(),
                                                app->run.get(), &app->mp_transition_handle_);
        app->run->playback_input = []() -> const th13::GameInput* {
            return th13::multiplayer::session.LocalDelayedInput();
        };
        app->wire_multiplayer_audio();
    }
    return 1;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_connect(const char* relay_url) {
    using namespace th13::sdl;
    if (!relay_url) return 0;
    return th13::multiplayer::session.Connect(relay_url) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_pump(double now_ms) {
    using namespace th13::sdl;
    return th13::multiplayer::session.Pump(std::uint64_t(now_ms)) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_ready() {
    using namespace th13::sdl;
    th13::multiplayer::session.MarkLocalReady();
    return th13::multiplayer::session.Start() ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_capture(unsigned held, double now_ms) {
    using namespace th13::sdl;
    if (!th13::multiplayer::session.CaptureLocal(held, std::uint64_t(now_ms))) return 0;
    th13::multiplayer::session.AdvanceCapturePhase();
    return 1;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_net_can_simulate() {
    using namespace th13::sdl;
    return th13::multiplayer::session.CanSimulate() ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE void th13_debug_mp_net_on_simulated() {
    using namespace th13::sdl;
    th13::multiplayer::session.OnFrameSimulated();
}

namespace {
std::unique_ptr<th13::multiplayer::WorldState> mp_world_snapshot;
th13::multiplayer::WorldState::ReplayView mp_replay_view;
bool mp_replay_captured = false;
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_snapshot_capture() {
    using namespace th13::sdl;
    static std::string report;
    if (!app || !app->run) {
        report = "{\"ok\":0,\"error\":\"run absent\"}";
        return report.c_str();
    }
    if (!mp_world_snapshot) mp_world_snapshot = std::make_unique<th13::multiplayer::WorldState>();
    th13::multiplayer::WorldState::ReplayView replay;
    const bool is_replay = app->replay_active && app->replay_cursor;
    if (is_replay) {
        replay.consumed = app->replay_consumed;
        replay.cursor_eof = false;
        app->replay_cursor->capture_cursor(replay.cursor_index, replay.cursor_eof);
        replay.finished = app->replay_finished;
        replay.input = app->replay_input;
    }
    if (!mp_world_snapshot->capture(app->run->battle, app->visual, is_replay ? &replay : nullptr,
                                    app->run->presentation.get())) {
        report = "{\"ok\":0,\"error\":\"capture failed\"}";
        return report.c_str();
    }
    if (is_replay) {
        mp_replay_view = replay;
        mp_replay_captured = true;
    } else {
        mp_replay_captured = false;
    }
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "{\"ok\":1,\"digest\":\"%016llx\",\"retained\":%zu}",
                  (unsigned long long)mp_world_snapshot->digest(), mp_world_snapshot->retained_bytes());
    report = buffer;
    return report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_snapshot_restore() {
    using namespace th13::sdl;
    static std::string report;
    if (!app || !app->run || !mp_world_snapshot || !mp_world_snapshot->ready()) {
        report = "{\"ok\":0,\"error\":\"snapshot absent\"}";
        return report.c_str();
    }
    if (mp_replay_captured && app->replay_active && app->replay_cursor) {
        app->replay_consumed = mp_replay_view.consumed;
        app->replay_cursor->restore_cursor(mp_replay_view.cursor_index, mp_replay_view.cursor_eof);
        app->replay_finished = mp_replay_view.finished;
        app->replay_input = mp_replay_view.input;
    }
    if (!mp_world_snapshot->restore(app->run->battle, app->visual, mp_replay_captured ? &mp_replay_view : nullptr,
                                    app->run->presentation.get())) {
        report = "{\"ok\":0,\"error\":\"restore failed\"}";
        return report.c_str();
    }
    th13::multiplayer::WorldState verify;
    const bool live_ok = verify.capture(app->run->battle, app->visual, nullptr, app->run->presentation.get());
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "{\"ok\":1,\"digest\":\"%016llx\",\"verified\":%d}",
                  live_ok ? (unsigned long long)verify.digest() : 0ull, live_ok ? 1 : 0);
    report = buffer;
    return report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_snapshot_digest() {
    using namespace th13::sdl;
    static std::string report;
    if (!app || !app->run || !mp_world_snapshot || !mp_world_snapshot->ready()) {
        report = "{\"ok\":0,\"error\":\"snapshot absent\"}";
        return report.c_str();
    }
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "{\"ok\":1,\"digest\":\"%016llx\"}",
                  (unsigned long long)mp_world_snapshot->digest());
    report = buffer;
    return report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_snapshot_digest_core() {
    using namespace th13::sdl;
    static std::string report;
    if (!app || !app->run || !mp_world_snapshot || !mp_world_snapshot->ready()) {
        report = "{\"ok\":0,\"error\":\"snapshot absent\"}";
        return report.c_str();
    }
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "{\"ok\":1,\"digest\":\"%016llx\"}",
                  (unsigned long long)mp_world_snapshot->digest_core());
    report = buffer;
    return report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_snapshot_digest_domains() {
    using namespace th13::sdl;
    static std::string report;
    if (!app || !app->run || !mp_world_snapshot || !mp_world_snapshot->ready()) {
        report = "{\"ok\":0,\"error\":\"snapshot absent\"}";
        return report.c_str();
    }
    char buffer[256];
    buffer[0] = 0;
    mp_world_snapshot->digest_domains(buffer, sizeof buffer);
    report = std::string("{\"ok\":1,\"domains\":\"") + buffer + "\"}";
    return report.c_str();
}

namespace {
th13::multiplayer::StageEntry mp_stage_entry;
bool mp_stage_entry_valid = false;
th13::multiplayer::SpectatorJournal mp_spectator;
std::vector<std::uint8_t> mp_spectator_wire;
bool mp_spectator_publish_ready = false;
std::string mp_report;
}
EMSCRIPTEN_KEEPALIVE int th13_debug_mp_replay_begin(double timestamp) {
    using namespace th13::sdl;
    if (!app) return 0;
    if (!mp_replay_archive) mp_replay_archive = std::make_unique<th13::multiplayer::ReplayArchive>();
    th13::multiplayer::SessionSetup setup;
    if (th13::multiplayer::session.Active()) {
        setup = th13::multiplayer::session.Setup();
    } else {
        setup.version = th13::multiplayer::SessionSetup::Version;
        setup.mode = 2;
        setup.session_id = 0x9001'0000'0000'0001ull;
        setup.player_count = 2;
        setup.local_player = 0;
        setup.difficulty = 2;
        setup.seed = 47932;
        setup.automatic = false;
        setup.requested_delay = setup.input_delay = 2;
        setup.selections = {0, 0, 0};
        setup.build = {1, 2, 3, 4};
    }
    return mp_replay_archive->Begin(setup, std::uint64_t(timestamp)) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_replay_append(unsigned frame, unsigned stage, unsigned held0, unsigned held1,
                                                     unsigned held2) {
    using namespace th13;
    if (!mp_replay_archive) return 0;
    Netplay::FrameInput inputs[3];
    const unsigned held[3] = {held0, held1, held2};
    const unsigned count = mp_replay_archive->Setup().player_count;
    if (count < 2 || count > 3) return 0;
    for (unsigned seat = 0; seat < count; ++seat)
        if (!multiplayer::InputLanes::Capture(held[seat], false, inputs[seat])) return 0;
    return mp_replay_archive->Append(frame, stage, inputs, count) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_replay_stage_entry(unsigned stage) {
    using namespace th13::sdl;
    if (!app || !app->run || !mp_replay_archive) return 0;
    th13::multiplayer::StageEntry entry;
    entry.Capture(app->run->battle, app->progress, app->run->score_view(), app->game_random.seed(),
                  app->game_random.index(), app->visual.seed(), app->visual.index());
    return mp_replay_archive->AppendStageEntry(stage, entry.Encode()) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_replay_encode(const char* name, unsigned score, unsigned completed) {
    using namespace th13::sdl;
    if (!mp_replay_archive) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    std::vector<std::uint8_t> wire;
    if (!mp_replay_archive->Encode(wire, name ? name : "mp", score, completed != 0)) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    mp_report = "{\"ok\":1,\"b64\":\"" + th13::multiplayer::detail::mp_base64_encode(wire.data(), wire.size()) +
                "\",\"frames\":" + std::to_string(mp_replay_archive->FrameCount()) + "}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_replay_load(const char* b64) {
    using namespace th13;
    const auto wire = th13::multiplayer::detail::mp_base64_decode(b64);
    if (!mp_replay_loaded) mp_replay_loaded = std::make_unique<multiplayer::ReplayArchive>();
    if (wire.empty() || !mp_replay_loaded->Load(wire.data(), wire.size())) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    const auto& setup = mp_replay_loaded->Setup();
    mp_report = "{\"ok\":1,\"frames\":" + std::to_string(mp_replay_loaded->FrameCount()) +
                ",\"chapters\":" + std::to_string(mp_replay_loaded->ChapterCount()) +
                ",\"completed\":" + (mp_replay_loaded->Completed() ? "1" : "0") +
                ",\"score\":" + std::to_string(mp_replay_loaded->Score()) +
                ",\"session\":" + std::to_string(setup.session_id) + "}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_replay_frame(unsigned frame) {
    using namespace th13;
    if (!mp_replay_loaded) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    const auto* decoded = mp_replay_loaded->FrameAt(frame);
    if (!decoded) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    mp_report = "{\"ok\":1,\"held\":[" + std::to_string(decoded->at(0).buttons) + "," +
                std::to_string(decoded->at(1).buttons) + "," + std::to_string(decoded->at(2).buttons) + "]}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_stage_entry_capture() {
    using namespace th13::sdl;
    if (!app || !app->run) return 0;
    mp_stage_entry.Capture(app->run->battle, app->progress, app->run->score_view(), app->game_random.seed(),
                           app->game_random.index(), app->visual.seed(), app->visual.index());
    mp_stage_entry_valid = true;
    return 1;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_stage_entry_restore() {
    using namespace th13::sdl;
    if (!app || !app->run || !mp_stage_entry_valid) return 0;
    std::uint16_t gameSeed = 0, visualSeed = 0;
    std::uint32_t gameIndex = 0, visualIndex = 0;
    mp_stage_entry.Restore(app->run->battle, app->progress, app->run->score_view(), gameSeed, gameIndex, visualSeed,
                           visualIndex);
    app->game_random.reseed_restore(gameSeed);
    app->game_random.set_index(gameIndex);
    app->visual.reseed_restore(visualSeed);
    app->visual.set_index(visualIndex);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_spectator_begin_publish() {
    using namespace th13::sdl;
    if (!app) return 0;
    th13::multiplayer::SessionSetup setup;
    if (th13::multiplayer::session.Active()) {
        setup = th13::multiplayer::session.Setup();
    } else {
        setup.version = th13::multiplayer::SessionSetup::Version;
        setup.mode = 2;
        setup.session_id = 0x9001'0000'0000'0002ull;
        setup.player_count = 2;
        setup.local_player = 0;
        setup.difficulty = 2;
        setup.seed = 47932;
        setup.automatic = false;
        setup.requested_delay = setup.input_delay = 2;
        setup.selections = {0, 0, 0};
        setup.build = {1, 2, 3, 4};
    }
    return mp_spectator.BeginPublish(setup) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_spectator_begin_viewing() {
    using namespace th13::sdl;
    if (!app) return 0;
    th13::multiplayer::SessionSetup setup;
    if (th13::multiplayer::session.Active()) {
        setup = th13::multiplayer::session.Setup();
    } else {
        setup.version = th13::multiplayer::SessionSetup::Version;
        setup.mode = 2;
        setup.session_id = 0x9001'0000'0000'0002ull;
        setup.player_count = 2;
        setup.local_player = 1;
        setup.difficulty = 2;
        setup.seed = 47932;
        setup.automatic = false;
        setup.requested_delay = setup.input_delay = 2;
        setup.selections = {0, 0, 0};
        setup.build = {1, 2, 3, 4};
    }
    return mp_spectator.BeginViewing(setup) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_spectator_record(unsigned frame, unsigned stage, unsigned held0, unsigned held1,
                                                        int with_entry) {
    using namespace th13::sdl;
    if (!app || !app->run) return 0;
    Netplay::FrameInput inputs[3];
    const unsigned held[3] = {held0, held1, 0};
    const unsigned count = 2;
    for (unsigned seat = 0; seat < 2; ++seat)
        if (!th13::multiplayer::InputLanes::Capture(held[seat], false, inputs[seat])) return 0;
    const std::vector<std::uint8_t>* entry = nullptr;
    if (with_entry) {
        th13::multiplayer::StageEntry capture;
        capture.Capture(app->run->battle, app->progress, app->run->score_view(), app->game_random.seed(),
                        app->game_random.index(), app->visual.seed(), app->visual.index());
        static std::vector<std::uint8_t> entryBytes;
        entryBytes = capture.Encode();
        entry = &entryBytes;
    }
    return mp_spectator.RecordFrame(frame, stage, inputs, count, entry) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_spectator_publish(unsigned confirmed, unsigned simulated) {
    using namespace th13;
    mp_spectator_wire.clear();
    const auto send = [&](const std::vector<std::uint8_t>& packet) {
        const std::uint32_t length = std::uint32_t(packet.size());
        mp_spectator_wire.push_back(std::uint8_t(length));
        mp_spectator_wire.push_back(std::uint8_t(length >> 8));
        mp_spectator_wire.push_back(std::uint8_t(length >> 16));
        mp_spectator_wire.push_back(std::uint8_t(length >> 24));
        mp_spectator_wire.insert(mp_spectator_wire.end(), packet.begin(), packet.end());
        return true;
    };
    const auto inputsAt = [&](std::uint32_t frame, std::array<Netplay::FrameInput, 3>& out) { return true; };
    const bool ok = mp_spectator.Publish(confirmed, simulated, inputsAt, send);
    mp_report = "{\"ok\":" + std::string(ok ? "1" : "0") +
                ",\"published\":" + std::to_string(mp_spectator.Published()) + ",\"failure\":\"" +
                mp_spectator.PublishFailureName() + "\"" + ",\"b64\":\"" +
                th13::multiplayer::detail::mp_base64_encode(mp_spectator_wire.data(), mp_spectator_wire.size()) + "\"}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_spectator_receive(const char* b64) {
    using namespace th13;
    const auto wire = th13::multiplayer::detail::mp_base64_decode(b64);
    if (wire.empty()) {
        mp_report = "{\"ok\":0}";
        return mp_report.c_str();
    }
    unsigned received = 0, events = 0;
    std::size_t at = 0;
    while (at + 4 <= wire.size()) {
        const std::uint32_t length = std::uint32_t(wire[at]) | std::uint32_t(wire[at + 1]) << 8 |
                                     std::uint32_t(wire[at + 2]) << 16 | std::uint32_t(wire[at + 3]) << 24;
        at += 4;
        if (!length || at + length > wire.size()) break;
        if (Netplay::IsSpectatorStageEvent(wire.data() + at, length)) {
            Netplay::SpectatorStageEvent event;
            if (Netplay::DecodeSpectatorStageEvent(wire.data() + at, length, &event) &&
                mp_spectator.ReceiveEvent(event))
                ++events;
        } else {
            Netplay::SpectatorFramePacket packet;
            if (Netplay::DecodeSpectatorFramePacket(wire.data() + at, length, &packet) &&
                mp_spectator.ReceiveFrame(packet))
                ++received;
        }
        at += length;
    }
    mp_report = "{\"ok\":1,\"events\":" + std::to_string(events) + ",\"frames\":" + std::to_string(received) +
                ",\"received\":" + std::to_string(mp_spectator.Received()) + "}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* th13_debug_mp_spectator_state() {
    using namespace th13;
    mp_report = "{\"publishing\":" + std::string(mp_spectator.Publishing() ? "1" : "0") +
                ",\"viewing\":" + std::string(mp_spectator.Viewing() ? "1" : "0") +
                ",\"published\":" + std::to_string(mp_spectator.Publishing() ? mp_spectator.Published() : 0) +
                ",\"received\":" + std::to_string(mp_spectator.Received()) +
                ",\"position\":" + std::to_string(mp_spectator.Position()) +
                ",\"seeking\":" + std::string(mp_spectator.Seeking() ? "1" : "0") +
                ",\"paused\":" + std::string(mp_spectator.Paused() ? "1" : "0") +
                ",\"ended\":" + std::string(mp_spectator.HistoryEnded() ? "1" : "0") + "}";
    return mp_report.c_str();
}

EMSCRIPTEN_KEEPALIVE void th13_debug_mp_slowdown(unsigned enabled) {
    th13::sdl::mp_slowdown_enabled = enabled != 0;
    th13::sdl::mp_governor.reset();
}

EMSCRIPTEN_KEEPALIVE int th13_debug_mp_bench_start(unsigned stage, int spell_slot, unsigned protect) {
    using namespace th13::sdl;
    if (!app || !app->run || !mp_started) return 0;
    const auto& setup = th13::multiplayer::session.Setup();
    const th13::i32 starting_stage = stage ? th13::i32(stage) : app->progress.stage;
    if (starting_stage != app->progress.stage || spell_slot >= 0) {
        const auto difficulty = th13::i32(setup.difficulty);
        if (spell_slot >= 0) {
            const auto* card = app->spell_catalog.variant(starting_stage, spell_slot, difficulty);
            if (!card) {
                last_error = "TH13 multiplayer bench spell card unavailable";
                return 0;
            }
            app->progress.selected_spell_id = card->id;
            app->progress.run_mode_flags = 0x20u;
        }
        if (!app->start_game(starting_stage)) {
            last_error = app->failure;
            return 0;
        }
        app->pending_destination = -1;
        app->progress.character = th13::i32(setup.selections[0]);
        app->progress.difficulty = difficulty;
        app->selected_stage = app->progress.stage = app->progress.starting_stage = starting_stage;
        app->frames = 0;
        app->game_random.reseed_restore(static_cast<std::uint16_t>(setup.seed));
        app->visual.reseed_restore(static_cast<std::uint16_t>(setup.seed));
        if (!app->begin_run()) {
            last_error = app->failure;
            return 0;
        }
    }
    if (protect) {
        auto& run = *app->run;
        run.record_input = [&run, record = std::move(run.record_input)](const th13::GameInput& input) {
            if (record) record(input);
            if (!run.transition_wait) return;
            auto& battle = run.battle;
            for (int i = 0; i < battle.seat_count; ++i) {
                auto& seat = battle.seats[size_t(i)];
                seat.invulnerable = std::max(seat.invulnerable, 3);
            }
        };
    }
    return 1;
}
}
