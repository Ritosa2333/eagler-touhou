#include <eagler/replay/ReplaySelection.hpp>
#include <cassert>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace {
namespace fs = std::filesystem;
using Recording = eagler::replay::SdlRecording;
using Selection = eagler::replay::ReplaySelection;
using Notice = Selection::Notice;
using Result = Recording::Result;

struct Input { std::uint32_t held, pressed, repeated; };
struct Gestures {
    int cancelled = 0, ignoredTaps = 0;
    void cancel() { ++cancelled; }
    void cancel_menu_tap() { ++ignoredTaps; }
};

void check(const fs::path& directory) {
    const auto utf8 = directory.u8string();
    Recording files{{utf8.begin(),utf8.end()}, "game_"};
    const auto first = directory / "GAME_01.RPY";
    std::ofstream(first) << "old";
    Recording::Target saved;
    Selection selection;
    int scans = 0;
    auto catalog = [&]() -> Recording& { ++scans; return files; };
    auto press = [&](int slot, std::uint32_t key, Notice expected, bool editing = false) {
        Input input{key,key,0};
        const auto notice = selection.Filter(slot,editing,input,catalog);
        assert(notice == expected);
        return input.pressed;
    };
    auto publish = [&](int slot) { return selection.Save(files,saved,slot,"new",3); };
    auto read = [&] {
        std::ifstream stream(first);
        return std::string{std::istreambuf_iterator<char>(stream),{}};
    };

    // A held control, a repeat and a second confirm key without releasing
    // the first cannot enter the editor or move the highlighted slot.
    assert(!press(0,1,Notice::Prompt));
    for (int n = 0; n < 60; ++n) {
        Input held{0x80001,0x80000,0x21};
        assert(selection.Filter(0,false,held,catalog) == Notice::None);
        assert(!(held.held | held.pressed | held.repeated));
    }
    assert(scans == 1 && read() == "old");
    press(0,0,Notice::None);
    assert(!press(0,0x20,Notice::None));
    assert(!press(0,2,Notice::Dismiss));
    assert(read() == "old");
    press(0,0,Notice::None);

    // Confirmed the original path, but it changed before name submission.
    assert(!press(0,1,Notice::Prompt));
    press(0,0,Notice::None);
    assert(press(0,0x80020,Notice::Dismiss) == 0x80000);
    assert(!press(0,1,Notice::None,true));
    press(0,0,Notice::None,true);
    Input early{1,1,0};
    assert(selection.Filter(0,true,early,catalog,false) == Notice::None && !early.pressed);
    Input moving{0x81,1,0x80};
    assert(selection.Filter(0,true,moving,catalog) == Notice::None && !moving.pressed && moving.repeated == 0x80);
    assert(press(0,0x81,Notice::None,true) == 0x80);
    Gestures gestures;
    auto frame = [&](std::uint32_t key, bool captured) {
        Input input{key,key,0};
        assert(selection.FilterWithTouch(0,true,input,catalog,true,gestures,captured) == Notice::None);
        return input.pressed;
    };
    assert(!frame(0,true) && gestures.cancelled == 1);
    assert(!frame(1,false)); // the gamepad remained held through chat
    assert(!frame(0,false));
    assert(frame(0x80,false) == 0x80 && gestures.ignoredTaps == 2);
    Input repeated{0x20,0,0x20};
    assert(selection.FilterWithTouch(0,true,repeated,catalog,true,gestures,false) == Notice::None);
    assert(gestures.ignoredTaps == 3 && repeated.repeated == 0x20);
    assert(frame(1,false) == 1);
    assert(press(0,3,Notice::None,true) == 2);
    assert(press(0,0x80100,Notice::None,true) == 0x100);
    std::ofstream(first) << "mid";
    assert(publish(0) == Result::Changed && read() == "mid");
    press(0,0,Notice::None);

    // Changed while the question itself was visible. A retry must ask again.
    assert(!press(0,1,Notice::Prompt));
    press(0,0,Notice::None);
    std::ofstream(first) << "now";
    assert(!press(0,1,Notice::Changed));
    press(0,0,Notice::None);
    assert(!press(0,1,Notice::Prompt));
    press(0,0,Notice::None);
    assert(!press(0,0x100,Notice::Dismiss));
    press(0,0,Notice::None);
    assert(!press(0,1,Notice::Prompt));
    press(0,0,Notice::None);
    assert(press(0,1,Notice::Dismiss) == 1);
    press(0,0,Notice::None,true);
    assert(read() == "now" && publish(0) == Result::Saved && read() == "new");

    // The last empty row goes straight to naming. Cancelling the editor or
    // leaving the room must discard the permission even for an empty slot.
    press(24,0,Notice::None);
    assert(press(24,1,Notice::Dismiss) == 1);
    press(24,0,Notice::None,true);
    press(24,0,Notice::None);
    assert(publish(24) != Result::Saved && !fs::exists(directory / files.Name(24)));
    selection.Reset();
    assert(press(24,1,Notice::Dismiss) == 1);
    selection.Reset();
    assert(publish(24) != Result::Saved && !fs::exists(directory / files.Name(24)));
    selection.Reset();
    assert(press(24,1,Notice::Dismiss) == 1);
    press(24,0,Notice::None,true);
    assert(publish(24) == Result::Saved && fs::exists(directory / files.Name(24)));
}
}

int main() {
    const auto id = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto directory = fs::temp_directory_path() / ("eagler-selection-" + std::to_string(id));
    if (!fs::create_directory(directory)) return 1;
    check(directory);
    fs::remove_all(directory);
}
