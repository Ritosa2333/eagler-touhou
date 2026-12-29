#include "Archive.hpp"
#include "Content.hpp"
#include "TitlePresentation.hpp"
#include "WebLanguagePack.hpp"
#include <eagler/io/Sha256.hpp>
#include <filesystem>
#include <fstream>
#include <iostream>

int main(int argc, char** argv) {
    using namespace th12host;
    if (argc != 2 && argc != 3)
        return 2;
    const std::string input = argv[1];
    const std::filesystem::path path(std::u8string(input.begin(), input.end()));
    const auto directory = std::filesystem::is_directory(path);
    const std::string content = directory ? input : "content";
    if (argc == 3 && std::string(argv[2]) == "--retail") {
        const auto bytes = Archive::build_for_tests({{"sig.anm", {0x1a, 0x2b}}, {"default.ecl", {7}}});
        std::ofstream out(path, std::ios::binary);
        out.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    }
    std::string error;
    if (!prepared::mounted.open(input, content, error)) {
        std::cerr << error;
        return 1;
    }
    Archive archive;
    if (!archive.open(input)) {
        std::cerr << archive.error;
        return 1;
    }
    if (argc == 3 && std::string(argv[2]) == "--overlay") {
        try {
            std::vector<MusicTrackInfo> tracks;
            WebLanguagePack pack;
            const std::vector<u8> json{std::istreambuf_iterator<char>(std::cin), {}};
            pack.read(json, archive, tracks);
            std::cout << pack.messages.size();
            return 0;
        } catch (const std::exception& ex) {
            std::cerr << ex.what();
            return 1;
        }
    }
    std::string name;
    while (std::getline(std::cin, name)) {
        std::vector<u8> bytes;
        if (name.starts_with("native-") || name.starts_with("overrides/")) {
            if (!host::exists(content + "/" + name) ||
                !host::read_file(content + "/" + name, bytes, 128 * 1024 * 1024))
                return 3;
        } else if (!archive.read(name, bytes))
            return 4;
        constexpr char hex[] = "0123456789abcdef";
        std::cout << name << ' ';
        for (auto b : eagler::io::sha256(bytes))
            std::cout << hex[b >> 4] << hex[b & 15];
        std::cout << '\n';
    }
}
