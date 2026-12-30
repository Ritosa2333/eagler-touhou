// Optional native child for native/test/game/game_volume_session_test.dart.
// Build with the desktop SDL3 toolchain and pass its absolute pathname as
// TOUHOU_TEST_VOLUME_HOST. Only the test's temporary save directory is used.
#include <eagler/audio/LauncherVolume.hpp>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <string>
#include <thread>

int main() {
    namespace fs = std::filesystem;
    auto& volume = eagler::audio::launcherVolume;
    int music = -1, effects = -1;
    volume.Load(music, effects);
    const char* run = std::getenv("EAGLER_VOLUME_RUN");
    if (!run || std::string_view(run).size() != 36) return 1;
    std::ofstream("observed", std::ios::app) << music << ' ' << effects << '\n';
    if (fs::exists("release")) return 0;
    for (int i = 0; !fs::exists("release"); ++i) {
        if (i == 500) return 2;
        std::this_thread::sleep_for(std::chrono::milliseconds(10));
    }
    // A failed publication must not mark the values saved. Retrying the
    // same pair should replace the previous file, including the launch id.
    constexpr auto blocked = ".eagler-volume.json.tmp";
    if (!fs::create_directory(blocked)) return 3;
    volume.Commit(12, 31);
    if (fs::exists(".eagler-volume.json") || !fs::remove(blocked)) return 4;
    volume.Commit(12, 31);
    std::string line;
    std::getline(std::ifstream(".eagler-volume.json"), line);
    return line.find(run) == std::string::npos ? 5 : 0;
}
