#include "Launch.hpp"

#include <cstdio>
#include <filesystem>
#include <initializer_list>
#include <stdexcept>
#include <vector>

namespace {
using namespace th11::desktop;

void check(bool value, const char* message) {
    if (!value) throw std::runtime_error(message);
}

Options options;
bool parse(bool multiplayer, std::initializer_list<const char*> arguments) {
    std::vector<std::string> args{"th14", "--save", "launch-test-saves"};
    args.insert(args.end(), arguments.begin(), arguments.end());
    std::vector<char*> words;
    for (auto& arg : args) words.push_back(arg.data());
    options = {};
    paths = {};
    return options.parse(int(words.size()), words.data(), multiplayer);
}
}  // namespace

int main() try {
    for (bool mp : {false, true}) {
        check(parse(mp, {"--content", "program/bin", "--archive", "用户 DATA/游戏.dat",
                         "--music-dir", "music files", "--language-pack", "packs/th14"}),
              "launcher arguments");
        check(paths.asset("th14.dat") == "用户 DATA/游戏.dat" && paths.asset("th14.data") == paths.archive,
              "the fallback name cannot select a second archive");
        check(paths.saves == "launch-test-saves" && paths.font == "program/bin/fonts/msgothic.ttc" &&
              paths.asset("unifont.otf") == "program/bin/unifont.otf", "installed resources");
        check(!options.no_music && paths.asset("music/th14_01.ogg") == "music files/th14_01.ogg",
              "independent music directory");
        check(paths.asset("thcrap/th14/") == "packs/th14/", "language root includes the game once");
        check(parse(mp, {"--content", "program", "--archive", "game.dat"}) && options.no_music,
              "optional tracks are absent");
        check(parse(mp, {"--data-dir", "standalone", "--save-dir", "launch-test-saves",
                         "--font", "gothic.ttc", "--replay", "demo.rpy", "--stage", "7",
                         "--uncapped", "--frame-times", "output.csv"}), "standalone replay arguments");
        check(!options.no_music && paths.asset("music/title.ogg") == "standalone/music/title.ogg" &&
              paths.asset("th14.data") == "standalone/th14.data" && paths.font == "gothic.ttc" &&
              options.uncapped && options.stage == 7, "standalone layout and replay timing");
        check(parse(mp, {"--data-dir", "legacy", "--no-music"}) && options.no_music, "no music");
        check(!parse(mp, {"--replay", "demo.rpy", "--stage", "8"}), "invalid replay stage");
        check(!parse(mp, {"--archive", "input.dat", "--replay", "demo.rpy", "--frame-times", "input.dat"}),
              "timing output would overwrite the original DATA");
        check(!parse(mp, {"--archive"}), "missing archive argument");
    }
    check(!parse(false, {"--launcher-room"}) && !parse(false, {"--room", "a.json"}),
          "the ordinary host must reject room arguments");
    const auto pending = std::filesystem::path("pending-launcher-room");
    check(!std::filesystem::exists(pending) &&
          parse(true, {"--save", "pending-launcher-room", "--launcher-room"}) && options.launcher_room &&
          !std::filesystem::exists(pending), "unverified room must not create saves");
    check(parse(true, {"--room", "a.json", "--replay", "match.rpy", "--uncapped"}),
          "standalone room replay");
    check(!parse(true, {"--launcher-room", "--room", "a.json"}) &&
          !parse(true, {"--launcher-room", "--replay", "b.rpy"}), "mixed room owners");
    return 0;
} catch (const std::exception& error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 1;
}
