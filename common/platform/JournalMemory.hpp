#pragma once

#include <cstddef>

// Private backend for the journal translation unit. A declined operation
// always uses the portable copy loop, including on hosts without an accelerator.
#if defined(__EMSCRIPTEN__) && !defined(__wasm64__)
#include "web/netplay/JournalCopy.inc"
#else
namespace Netplay::journal_memory
{
inline bool copy(void *, const void *, std::size_t) { return false; }
inline bool batch(void *, const void *, std::size_t, std::size_t) { return false; }
}
#endif
