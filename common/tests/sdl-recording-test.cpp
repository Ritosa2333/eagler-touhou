#include <eagler/replay/SdlRecording.hpp>
#include <cassert>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace {
namespace fs = std::filesystem;
using Recording = eagler::replay::SdlRecording;
using Choice = Recording::Choice;
using Result = Recording::Result;

void put(const fs::path& path, const std::string& contents) {
    std::ofstream file(path, std::ios::binary);
    file << contents;
    file.close();
    assert(file);
}

std::string readFile(const fs::path& path) {
    std::ifstream file(path, std::ios::binary);
    assert(file);
    return {std::istreambuf_iterator<char>(file), {}};
}

void check(const fs::path& root) {
    const auto utf8 = root.u8string();
    Recording files{{utf8.begin(), utf8.end()}, "game_"};
    Recording::Selection current;
    Recording::Target saved;
    const auto publish = [&](int slot) {
        return files.Save(saved, slot, "new", 3, current);
    };
    assert(files.Begin(-1, current) == Choice::Failed);
    assert(files.Begin(25, current) == Choice::Failed);

    // The UI lists the actual name. Replacing that slot must not silently
    // create a lower-case sibling or update a different file.
    const auto upper = root / "GAME_02.RPYX";
    put(upper, "old");
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(publish(1) == Result::Failed);
    assert(files.Save(saved, 1, "new", 3) == Result::Failed);
    assert(readFile(upper) == "old");
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    assert(publish(1) == Result::Saved);
    assert(readFile(upper) == "new" && !fs::exists(root / "game_02.rpy"));
    assert(publish(1) == Result::Failed);

    const auto other = root / "game_02.rpy";
    put(other, "abc");
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(files.slots[1] == "game_02.rpy");
    assert(files.Confirm(current) == Choice::Occupied);
    assert(publish(1) == Result::Saved);
    assert(readFile(other) == "new" && readFile(upper) == "new");
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    assert(publish(2) == Result::Failed);
    assert(!fs::exists(root / "game_03.rpy"));

    // A second writer can replace a file with equally many bytes while the
    // prompt is open or while the player is entering a name.
    put(other, "AB");
    assert(files.Begin(1, current) == Choice::Occupied);
    put(other, "CD");
    assert(files.Confirm(current) == Choice::Changed);
    assert(publish(1) == Result::Failed);
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    put(other, "EF");
    assert(publish(1) == Result::Changed);
    assert(readFile(other) == "EF" && !fs::exists(root / "game_02.rpy.tmp"));
    assert(files.Begin(1, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    assert(fs::remove(other));
    assert(publish(1) == Result::Changed);
    assert(!fs::exists(other) && readFile(upper) == "new");

    const auto first = root / "game_01.rpy";
    assert(files.Begin(0, current) == Choice::Empty);
    put(first, "late");
    assert(publish(0) == Result::Changed);
    assert(readFile(first) == "late");
    assert(files.Begin(24, current) == Choice::Empty);
    assert(publish(24) == Result::Saved);
    assert(readFile(root / "game_25.rpy") == "new");

    // Never replace a reserved slot, a directory or the last good copy.
    put(root / "game_01.rpy.tmp", "peer");
    assert(files.Begin(0, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    assert(publish(0) == Result::Busy);
    assert(readFile(first) == "late" && readFile(root / "game_01.rpy.tmp") == "peer");
    assert(fs::create_directory(root / "game_04.rpy"));
    assert(files.Begin(3, current) == Choice::Failed);
    assert(publish(3) == Result::Failed);

    saved.clear();
    for (int i = 0; i < 99; ++i)
        if (i != 0 && i != 1 && i != 3 && i != 24) put(root / files.Name(i), "prior");
    assert(files.Full());
    assert(files.Save(saved, -1, "auto", 4) == Result::Full);
    assert(readFile(first) == "late");
    assert(fs::remove(root / "game_74.rpy"));
    assert(files.Save(saved, -1, "auto", 4) == Result::Saved);
    assert(files.Save(saved, -1, "next", 4) == Result::Saved);
    assert(readFile(root / "game_74.rpy") == "next");
    put(root / "game_74.rpy", "peer");
    assert(files.Save(saved, -1, "exit", 4) == Result::Full);
    assert(readFile(root / "game_74.rpy") == "peer");
    assert(fs::remove(root / "game_76.rpy"));
    assert(files.Save(saved, -1, "exit", 4) == Result::Saved);
    assert(readFile(root / "game_76.rpy") == "exit");
    assert(readFile(root / "game_74.rpy") == "peer");

    // Refusing the manual replacement must survive the automatic exit sync.
    assert(files.Begin(24, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    assert(publish(24) == Result::Saved);
    assert(files.Begin(24, current) == Choice::Occupied);
    assert(files.Confirm(current) == Choice::Occupied);
    put(root / "game_25.rpy", "alt");
    assert(publish(24) == Result::Changed);
    assert(files.Save(saved, -1, "exit", 4) == Result::Full);
    assert(readFile(root / "game_25.rpy") == "alt");

    // A writer can reserve the last free slot before publishing it.
    // Releasing the reservation should be sufficient for the next flush.
    const auto last = root / "game_99.rpy";
    const auto reservation = root / "game_99.rpy.tmp";
    assert(fs::remove(last));
    put(reservation, "pending");
    assert(!files.Full());
    assert(files.Save(saved, -1, "auto", 4) == Result::Busy);
    assert(!fs::exists(last) && readFile(reservation) == "pending");
    assert(fs::remove(reservation));
    assert(files.Save(saved, -1, "auto", 4) == Result::Saved);
    assert(readFile(last) == "auto");
    put(reservation, "other");
    assert(files.Save(saved, -1, "next", 4) == Result::Busy);
    assert(readFile(last) == "auto" && readFile(reservation) == "other");
    assert(fs::remove(reservation));
    assert(files.Save(saved, -1, "next", 4) == Result::Saved);
    assert(readFile(last) == "next");

    // Do not block an unrelated available slot.
    saved.clear();
    assert(fs::remove(first));
    assert(fs::remove(last));
    assert(files.Save(saved, -1, "more", 4) == Result::Saved);
    assert(!fs::exists(first) && readFile(root / "game_01.rpy.tmp") == "peer");
    assert(readFile(upper) == "new" && readFile(last) == "more");
}
}

int main() {
    const auto id = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto root = fs::temp_directory_path() / ("eagler-recording-" + std::to_string(id));
    if (!fs::create_directory(root)) return 1;
    check(root);
    fs::remove_all(root);
}
