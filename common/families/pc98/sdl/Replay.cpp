#include "Replay.hpp"
#include <zlib.h>
#include <array>
#include <fstream>
#include <limits>
#include <stdexcept>

namespace eagler::pc98 {
std::vector<std::uint8_t> ReadReplay(const std::filesystem::path& file, std::size_t limit) {
    if (!std::filesystem::is_regular_file(file)) throw std::runtime_error("Missing PC-98 replay");
    std::ifstream input(file, std::ios::binary | std::ios::ate);
    const std::streamoff length = input.tellg();
    if (length <= 0 || static_cast<std::uintmax_t>(length) > limit ||
        length > std::numeric_limits<std::streamsize>::max())
        throw std::runtime_error("Invalid PC-98 replay size");
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(length));
    input.seekg(0);
    if (!input.read(reinterpret_cast<char*>(bytes.data()), static_cast<std::streamsize>(length)) ||
        input.peek() != std::char_traits<char>::eof() || input.bad())
        throw std::runtime_error("Cannot read PC-98 replay");
    return bytes;
}

std::vector<std::uint8_t> GunzipReplay(std::span<const std::uint8_t> bytes, std::size_t limit) {
    if (bytes.empty() || bytes.size() > std::numeric_limits<uInt>::max())
        throw std::runtime_error("Invalid PC-98 replay stream");
    z_stream stream{};
    stream.next_in = const_cast<Bytef*>(bytes.data());
    stream.avail_in = static_cast<uInt>(bytes.size());
    if (inflateInit2(&stream, 15 + 16) != Z_OK) throw std::runtime_error("Cannot decompress PC-98 replay");
    struct End {
        z_stream& stream;
        ~End() { inflateEnd(&stream); }
    } end{stream};
    std::array<Bytef, 32768> chunk;
    std::vector<std::uint8_t> result;
    for (;;) {
        stream.next_out = chunk.data();
        stream.avail_out = static_cast<uInt>(chunk.size());
        const int status = inflate(&stream, Z_NO_FLUSH);
        const auto count = chunk.size() - stream.avail_out;
        if ((status != Z_OK && status != Z_STREAM_END) || count > limit - result.size())
            throw std::runtime_error("Invalid or oversized PC-98 replay");
        result.insert(result.end(), chunk.begin(), chunk.begin() + count);
        if (status == Z_STREAM_END) {
            if (stream.avail_in || result.empty()) throw std::runtime_error("Invalid PC-98 replay payload");
            return result;
        }
    }
}
}
