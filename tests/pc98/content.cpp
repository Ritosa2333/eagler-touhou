#include "Content.hpp"
#include <SDL3/SDL.h>
#include <array>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <string>

namespace fs = std::filesystem;
namespace {
void Require(bool condition) {
    if (!condition) throw std::runtime_error("PC-98 content contract failed");
}

void Package(const fs::path& file, const std::string& name, const std::string& payload) {
    const std::string json = R"({"schema":"eagler-touhou/pc98-content/1","game":"test","files":[{"path":")"
        + name + R"(","offset":0,"bytes":3,"sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}]})";
    std::ofstream output(file, std::ios::binary);
    output << "EPC98PK1";
    for (unsigned shift = 0; shift != 32; shift += 8) output.put(static_cast<char>(json.size() >> shift));
    output << json << payload;
    Require(output.good());
}
}

int main(int argc, char** argv) {
    Require(argc == 2);
    using eagler::pc98::Content;
    const fs::path base = argv[1];
    fs::create_directories(base);
    const fs::path file = base / "test.data";
    Package(file, "root/sub/a.bin", "abc");
    fs::path unpacked;
    {
        Content content;
        unpacked = content.Open(base, "test", "root/");
        Require(unpacked != base);
        std::ifstream input(unpacked / "sub/a.bin");
        std::string bytes;
        input >> bytes;
        Require(bytes == "abc");
    }
    Require(!fs::exists(unpacked) && fs::exists(file));
    for (const auto& game : {"test", "wrong"}) {
        Package(file, "root/data", std::string(game) == "test" ? "abd" : "abc");
        bool rejected = false;
        try { Content content; content.Open(file, game, "root/"); }
        catch (const std::runtime_error&) { rejected = true; }
        Require(rejected);
    }
    fs::remove(file);
    Content folder;
    Require(folder.Open(base, "test", "root/") == base);
}
