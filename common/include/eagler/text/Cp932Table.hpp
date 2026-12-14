#pragma once

#include <cstddef>

namespace eagler::text {

// Native packages store CP932 before CP936. Standalone content directories
// and Web mounts can provide just the first table.
inline constexpr std::size_t cp932Bytes = 65536 * 2;

template<class Read>
bool ReadCp932Table(Read read) {
#ifndef __EMSCRIPTEN__
    if (read("/fonts/codepages.bin", 2 * cp932Bytes)) return true;
#endif
    return read("/fonts/cp932.bin", cp932Bytes);
}

} // namespace eagler::text
