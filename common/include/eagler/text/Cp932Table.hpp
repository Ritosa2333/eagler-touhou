#pragma once

#include <cstddef>

namespace eagler::text {

// The Android font bundle stores CP932 first, then CP936. Other hosts
// supply just the CP932 table. Both use 16-bit entries indexed by code.
inline constexpr std::size_t cp932Bytes = 65536 * 2;
#ifdef __ANDROID__
inline constexpr char cp932Path[] = "/fonts/codepages.bin";
inline constexpr std::size_t cp932FileBytes = 2 * cp932Bytes;
#else
inline constexpr char cp932Path[] = "/fonts/cp932.bin";
inline constexpr std::size_t cp932FileBytes = cp932Bytes;
#endif

} // namespace eagler::text
