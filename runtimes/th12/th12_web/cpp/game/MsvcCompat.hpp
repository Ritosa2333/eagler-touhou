#pragma once

#if defined(_MSC_VER) && !defined(__clang__)
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <intrin.h>

#ifndef __ATOMIC_RELAXED
#define __ATOMIC_RELAXED 0
#define __ATOMIC_CONSUME 1
#define __ATOMIC_ACQUIRE 2
#define __ATOMIC_RELEASE 3
#define __ATOMIC_ACQ_REL 4
#define __ATOMIC_SEQ_CST 5
#endif

[[noreturn]] inline void __builtin_trap() noexcept { std::abort(); }
[[noreturn]] inline void __builtin_unreachable() noexcept { __assume(0); }
inline const void* __builtin_assume_aligned(const void* ptr, std::size_t) noexcept { return ptr; }
inline void* __builtin_assume_aligned(void* ptr, std::size_t) noexcept { return ptr; }
inline void __atomic_signal_fence(int) noexcept { std::atomic_signal_fence(std::memory_order_seq_cst); }

template <class T>
inline T __atomic_load_n(const T* ptr, int) noexcept {
    T out{};
    if constexpr (sizeof(T) == 1) {
        const char raw = _InterlockedOr8(reinterpret_cast<volatile char*>(const_cast<T*>(ptr)), 0);
        std::memcpy(&out, &raw, 1);
    } else if constexpr (sizeof(T) == 2) {
        const short raw = _InterlockedOr16(reinterpret_cast<volatile short*>(const_cast<T*>(ptr)), 0);
        std::memcpy(&out, &raw, 2);
    } else if constexpr (sizeof(T) == 4) {
        const long raw = _InterlockedOr(reinterpret_cast<volatile long*>(const_cast<T*>(ptr)), 0);
        std::memcpy(&out, &raw, 4);
    } else if constexpr (sizeof(T) == 8) {
        const __int64 raw = _InterlockedOr64(reinterpret_cast<volatile __int64*>(const_cast<T*>(ptr)), 0);
        std::memcpy(&out, &raw, 8);
    } else {
        static_assert(sizeof(T) <= 8, "Unsupported atomic load size");
    }
    return out;
}

template <class T, class V>
inline void __atomic_store_n(T* ptr, V value, int) noexcept {
    const T typed = static_cast<T>(value);
    if constexpr (sizeof(T) == 1) {
        char raw = 0;
        std::memcpy(&raw, &typed, 1);
        _InterlockedExchange8(reinterpret_cast<volatile char*>(ptr), raw);
    } else if constexpr (sizeof(T) == 2) {
        short raw = 0;
        std::memcpy(&raw, &typed, 2);
        _InterlockedExchange16(reinterpret_cast<volatile short*>(ptr), raw);
    } else if constexpr (sizeof(T) == 4) {
        long raw = 0;
        std::memcpy(&raw, &typed, 4);
        _InterlockedExchange(reinterpret_cast<volatile long*>(ptr), raw);
    } else if constexpr (sizeof(T) == 8) {
        __int64 raw = 0;
        std::memcpy(&raw, &typed, 8);
        _InterlockedExchange64(reinterpret_cast<volatile __int64*>(ptr), raw);
    } else {
        static_assert(sizeof(T) <= 8, "Unsupported atomic store size");
    }
}

template <class T>
inline void __atomic_load(const T* src, T* dst, int order) noexcept {
    *dst = __atomic_load_n(src, order);
}

template <class T>
inline void __atomic_store(T* dst, const T* src, int order) noexcept {
    __atomic_store_n(dst, *src, order);
}
#endif
