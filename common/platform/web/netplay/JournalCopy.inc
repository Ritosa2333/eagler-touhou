#include <emscripten/emscripten.h>
// Keep the existing Safari 14.1 target. Its compatibility lowering rewrites
// WASM memory.copy; TypedArray.copyWithin still uses the engine's native bulk
// copy on those browsers. Resolve HEAPU8 on EVERY call after memory growth.
EM_JS(void, eagler_journal_copy_bytes, (void *destination, const void *source, std::size_t size), {
    const to = destination >>> 0, from = source >>> 0, length = size >>> 0;
    if (length > HEAPU8.length || from > HEAPU8.length - length ||
        to > HEAPU8.length - length || (length && (!from || !to)))
        throw new RangeError('rollback copy outside WASM memory');
    HEAPU8.copyWithin(to, from, from + length);
});

// Block's wasm32 layout is checked at the call site. Read its existing
// insertion-order suffix instead of allocating a second descriptor queue.
EM_JS(void, eagler_journal_copy_capture_batch,
      (void *destination, const void *blocks, std::size_t first, std::size_t end), {
    const heap = HEAPU8, words = HEAPU32;
    const arena = destination >>> 0, base = blocks >>> 0;
    const begin = first >>> 0, finish = end >>> 0;
    if (!base || (base & 3) || finish < begin || base > heap.length ||
        finish > (heap.length - base) / 24)
        throw new RangeError('rollback block queue outside WASM memory');
    for (let index = begin; index < finish; ++index) {
        const word = (base + index * 24) >>> 2;
        const from = words[word] >>> 0;
        const offset = words[word + 1] >>> 0;
        const length = words[word + 2] >>> 0;
        if (length < 1024) continue;
        // Do not wrap arena + offset: the original helper also rejects a
        // destination range that exceeds the current memory.
        const to = arena + offset;
        if (length > heap.length || from > heap.length - length ||
            to > heap.length - length || (length && (!from || !to)))
            throw new RangeError('rollback copy outside WASM memory');
        heap.copyWithin(to, from, from + length);
    }
});

namespace Netplay::journal_memory
{
inline bool copy(void *destination, const void *source, std::size_t size)
{
    eagler_journal_copy_bytes(destination, source, size);
    return true;
}

template<typename Block>
bool batch(void *destination, const Block *blocks, std::size_t first, std::size_t end)
{
    static_assert(sizeof(Block) == 24 && offsetof(Block, address) == 0 &&
                  offsetof(Block, offset) == 4 && offsetof(Block, size) == 8,
                  "capture batch JS requires the wasm32 Block layout");
    eagler_journal_copy_capture_batch(destination, blocks, first, end);
    return true;
}
}
