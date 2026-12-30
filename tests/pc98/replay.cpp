#include "Content.hpp"
#include "Host.hpp"
#include "Replay.hpp"
#include <zlib.h>
#include <fstream>
#include <stdexcept>
#include <vector>

namespace pc98 = eagler::pc98;
namespace fs = std::filesystem;
using Bytes = std::vector<std::uint8_t>;

namespace {
void Check(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

void Reject(auto operation) {
    try {
        operation();
    } catch (const std::runtime_error&) {
        return;
    }
    throw std::runtime_error("Invalid PC-98 recording accepted");
}

bool Parse(pc98::Options& options, std::vector<std::string> arguments) {
    std::vector<char*> argv;
    for (auto& argument : arguments) argv.push_back(argument.data());
    return pc98::ParseOptions(options, static_cast<int>(argv.size()), argv.data());
}

Bytes Gzip(Bytes input) {
    z_stream stream{};
    Check(deflateInit2(&stream, Z_DEFAULT_COMPRESSION, Z_DEFLATED, MAX_WBITS + 16, 8,
                       Z_DEFAULT_STRATEGY) == Z_OK, "gzip init");
    Bytes compressed(deflateBound(&stream, static_cast<uLong>(input.size())));
    stream.next_in = input.data();
    stream.avail_in = static_cast<uInt>(input.size());
    stream.next_out = compressed.data();
    stream.avail_out = static_cast<uInt>(compressed.size());
    const auto status = deflate(&stream, Z_FINISH);
    compressed.resize(stream.total_out);
    Check(deflateEnd(&stream) == Z_OK && status == Z_STREAM_END, "gzip failed");
    return compressed;
}
}

int main() {
    const std::vector<std::string> play{"game", "--archive", "game.dat", "--save", "replay-unused",
                                        "--replay", "test-recording.gz"};
    pc98::Options unsupported, options;
    Check(!Parse(unsupported, play), "Replay needs a format reader");
    options.allowReplay = true;
    Check(Parse(options, play) && options.replay == play.back(), "Missing replay path");
    pc98::Content temporary;
    const auto root = temporary.Workspace();
    options.save = root / options.save;
    options.replay = root / options.replay;
    pc98::ResolvePaths(options, "ReplayTest");
    Check(!fs::exists(options.save), "Playback created a save directory");
    const std::vector<std::string> content{"game", "--archive", "game.dat"};
#ifdef __ANDROID__
    const std::vector<std::string> room{"--room-json", "{}"};
#else
    const std::vector<std::string> room{"--launcher-room"};
#endif
    auto arguments = content;
    arguments.insert(arguments.end(), room.begin(), room.end());
    pc98::Options lobby;
    lobby.allowRoom = lobby.allowReplay = true;
    Check(Parse(lobby, arguments), "Unambiguous room arguments rejected");
    auto invalid = [&](std::vector<std::string> args, const std::vector<std::string>& extra) {
        args.insert(args.end(), extra.begin(), extra.end());
        pc98::Options mixed;
        mixed.allowRoom = mixed.allowReplay = true;
        Check(!Parse(mixed, args), "Ambiguous or empty recording source accepted");
    };
    invalid(play, room);
    invalid(arguments, {"--replay", "recording.gz"});
    invalid(arguments, room);
    invalid(play, {"--replay", "second.gz"});
    invalid(content, {"--replay", ""});
    invalid(content, {"--replay"});
#ifdef __ANDROID__
    invalid(content, {"--room-json", ""});
    invalid(play, {"--room-json", ""});
#endif

    // A partial chunk after two full buffers must count against the same limit.
    const Bytes expected(65537, 0x4d);
    auto data = Gzip(expected);
    std::ofstream(options.replay, std::ios::binary).write(
        reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size()));
    const auto recorded = pc98::ReadReplay(options.replay, data.size());
    Check(recorded == data && pc98::GunzipReplay(recorded, expected.size()) == expected,
          "Gzip lost the final bytes");
    Reject([&]{ pc98::ReadReplay(options.replay, data.size() - 1); });
    fs::remove(options.replay);
    Reject([&]{ pc98::ReadReplay(options.replay, data.size()); });
    Reject([&]{ pc98::GunzipReplay(recorded, expected.size() - 1); });
    Reject([&]{ pc98::GunzipReplay(Gzip({}), expected.size()); });
    data.push_back(0);
    Reject([&]{ pc98::GunzipReplay(data, expected.size()); });
    data.pop_back();
    data.back() ^= 1;
    Reject([&]{ pc98::GunzipReplay(data, expected.size()); });
    data.pop_back();
    Reject([&]{ pc98::GunzipReplay(data, expected.size()); });
}
