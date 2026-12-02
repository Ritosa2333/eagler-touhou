#pragma once
#include "Types.hpp"
namespace th10 {
// Numeric arguments use 32-bit Windows words. Host string addresses retain the
// selected platform's pointer width; doubles and 64-bit integers occupy two words.
using TextArgument=std::uintptr_t;
// Returns the full output length, or -1 for an unsupported/invalid format.
i32 format_text(char* output,u32 capacity,const char* format,const TextArgument* arguments,u32 count=0xffffffffu) noexcept;
// Fixed-width argument stream used by the Wasm export and encoded numeric data.
i32 format_text_words(char* output,u32 capacity,const char* format,const u32* words,u32 count=0xffffffffu) noexcept;
}
