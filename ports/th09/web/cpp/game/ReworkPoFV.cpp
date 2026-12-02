#include "ReworkPoFV.hpp"
#include <algorithm>
#include <cstring>
#define MINIZ_NO_ZLIB_COMPATIBLE_NAMES
#include "../third_party/miniz/miniz.h"

namespace th09::rework_pofv {
namespace {
struct Delta {
    const char* name;
    u32 checksum, size, packed_size;
    const char* compressed;
};
constexpr Delta deltas[] = {
#include "ReworkPoFVData.inc"
};
}

bool apply(const char* name, std::vector<u8>& bytes) {
    for (const auto& delta : deltas) {
        if (std::strcmp(name, delta.name) != 0) continue;
        // Raw DEFLATE uses the retail file as its preset 32 KiB dictionary.
        const size_t dictionary = std::min<size_t>(bytes.size(), TINFL_LZ_DICT_SIZE);
        std::vector<u8> buffer(dictionary + delta.size);
        std::copy(bytes.end()-dictionary, bytes.end(), buffer.begin());
        auto* output = buffer.data() + dictionary;
        size_t input_size = delta.packed_size, output_size = delta.size;
        tinfl_decompressor decoder;
        tinfl_init(&decoder);
        const auto status = tinfl_decompress(&decoder, reinterpret_cast<const u8*>(delta.compressed),
            &input_size, buffer.data(), output, &output_size, TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF);
        if (status != TINFL_STATUS_DONE || input_size != delta.packed_size || output_size != delta.size ||
            mz_crc32(0, output, output_size) != delta.checksum) return false;
        bytes.assign(output, output+output_size);
        break;
    }
    return true;
}
}
