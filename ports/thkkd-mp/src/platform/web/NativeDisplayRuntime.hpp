#pragma once
#include "platform/web/RenderQueue.hpp"
#include "core/runtime/GameStartEntryMemory.hpp"
#include "core/frontend/MenuScenePlatform.hpp"
#include "core/math/Random.hpp"
#include "core/math/GameMath.hpp"
#include "core/math/CrtSse2Trig.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

namespace kaikeidou {

enum class NativeAlu { add, sub, xor_, and_, or_, shl, sar, shr };

struct NativeDisplayData {
    static const std::uint8_t kConstants[];
    static const std::size_t kConstantsSize;
    static std::uint32_t lookup_jump_table(std::uint32_t addr) noexcept;
};

struct NativeMemRegion {
    std::uint32_t start;
    std::uint32_t end;
    std::uint32_t max_end;
    std::uint8_t* ptr;
};

struct NativeDisplayCtx {
    using U = std::uint32_t;
    using Q = std::uint64_t;

    static constexpr U kMemBase = 0xa70000u;
    static constexpr U kMemEnd = 0xb50000u;
    static constexpr U kNumPages = (kMemEnd - kMemBase) >> 12; // 224 pages (896 KB virtual range)
    static constexpr U kStackBase = 0x1800000u;
    static constexpr U kStackSize = 0x10000u; // 64 KB stack

    std::array<U, 8> reg{};
    std::array<long double, 16> floating_stack{};
    unsigned stack_size = 0, precision = 64;
    U control = 0x37fu, fstatus = 0;
    bool z = false, s = false, o = false, c = false, p = false;

    std::array<std::uint8_t, kStackSize> stack{};
    std::vector<NativeMemRegion> regions;
    std::array<const std::uint8_t*, kNumPages> fast_ro{};
    std::array<std::uint8_t*, kNumPages> scratch_pages{};
    std::array<std::array<std::uint8_t, 4096>, 48> scratch_pool{};
    unsigned scratch_used = 0;
    GameStartEntryMemory* fallback_memory = nullptr;

    RenderQueue* queue = nullptr;
    MenuScenePlatform* host_platform = nullptr;
    void (*enemy_motion_cb)(void*, std::uint32_t) = nullptr;
    void* enemy_motion_user = nullptr;
    void (*seat_layer_cb)(void*, std::uint32_t) = nullptr;
    void* seat_layer_user = nullptr;
    int seat_held_override = -1;
    std::array<U, 9> seat_bindings{};

    static constexpr std::uint8_t kProjectileStyles[33]{
        0,1,14,14,14,14,14,14,14,14,14,14,14,2,14,14,14,
        3,4,5,6,7,8,6,9,14,10,11,12,14,14,14,13
    };
    static constexpr std::uint8_t kWeaponStyles[23]{
        0,1,2,9,9,9,9,9,9,9,3,4,5,9,9,9,9,9,9,9,6,7,8
    };

    void rebind(GameStartEntryMemory& memory) {
        fallback_memory = &memory;
        regions.clear();
        memory.for_each_binding([&](U addr, std::size_t size, std::uint8_t* ptr) {
            if (ptr && size) {
                const U end = static_cast<U>(addr + size);
                regions.push_back({addr, end, end, ptr});
            }
        });
        std::sort(regions.begin(), regions.end(), [](const NativeMemRegion& a, const NativeMemRegion& b) {
            return a.start != b.start ? a.start < b.start : a.end > b.end;
        });
        U running_max = 0;
        for (auto& r : regions) {
            if (r.end > running_max) running_max = r.end;
            r.max_end = running_max;
        }
        fast_ro.fill(nullptr);
        for (U pg = 0; pg < kNumPages; ++pg) {
            const U page_addr = kMemBase + (pg << 12);
            const U page_end = page_addr + 4096u;
            for (const auto& r : regions) {
                if (r.start <= page_addr && page_end <= r.end) {
                    fast_ro[pg] = r.ptr + (page_addr - r.start);
                    break;
                }
            }
        }
    }

    void begin_frame() noexcept {
        reg.fill(0);
        reg[4] = kStackBase + 0x8000u;
        reg[5] = reg[4];
        stack_size = 0;
        control = precision == 24 ? 0x7fu : precision == 53 ? 0x27fu : 0x37fu;
        fstatus = 0;
        scratch_pages.fill(nullptr);
        scratch_used = 0;
    }

    const std::uint8_t* read_region_byte_ptr(U address, U n) const noexcept {
        // Binary search last region with start <= address.
        std::size_t lo = 0, hi = regions.size();
        while (lo < hi) {
            const std::size_t mid = lo + (hi - lo) / 2;
            if (regions[mid].start <= address) lo = mid + 1;
            else hi = mid;
        }
        for (std::size_t i = lo; i > 0;) {
            --i;
            const auto& r = regions[i];
            if (r.max_end < address + n) break;
            if (r.end >= address + n && r.start <= address) return r.ptr + (address - r.start);
        }
        return nullptr;
    }

    std::uint8_t* ensure_scratch_page(U pg) noexcept {
        if (scratch_pages[pg]) return scratch_pages[pg];
        if (scratch_used >= scratch_pool.size()) return nullptr;
        std::uint8_t* dst = scratch_pool[scratch_used++].data();
        const U page_addr = kMemBase + (pg << 12);
        if (fast_ro[pg]) {
            std::memcpy(dst, fast_ro[pg], 4096);
        } else {
            std::memset(dst, 0, 4096);
            for (const auto& r : regions) {
                if (r.end <= page_addr || r.start >= page_addr + 4096u) continue;
                const U a = std::max(page_addr, r.start);
                const U b = std::min(page_addr + 4096u, r.end);
                if (a < b) std::memcpy(dst + (a - page_addr), r.ptr + (a - r.start), b - a);
            }
        }
        scratch_pages[pg] = dst;
        return dst;
    }

    template<unsigned N>
    Q load(U address) const noexcept {
        if (address >= kStackBase && address + N <= kStackBase + kStackSize) {
            Q val = 0;
            std::memcpy(&val, stack.data() + (address - kStackBase), N);
            return val;
        }
        if (address >= kMemBase && address + N <= kMemEnd) {
            const U pg = (address - kMemBase) >> 12;
            const U off = address & 0xfffu;
            if (off + N <= 4096u) {
                const std::uint8_t* p = scratch_pages[pg] ? scratch_pages[pg] : fast_ro[pg];
                if (p) {
                    Q val = 0;
                    std::memcpy(&val, p + off, N);
                    return val;
                }
            }
            if (const std::uint8_t* rp = read_region_byte_ptr(address, N)) {
                if (!scratch_pages[pg] && (off + N <= 4096u || !scratch_pages[pg + 1])) {
                    Q val = 0;
                    std::memcpy(&val, rp, N);
                    return val;
                }
            }
            Q val = 0;
            for (unsigned i = 0; i < N; ++i) {
                const U a = address + i;
                const U p2 = (a - kMemBase) >> 12;
                const U o2 = a & 0xfffu;
                std::uint8_t b = 0;
                if (scratch_pages[p2]) b = scratch_pages[p2][o2];
                else if (fast_ro[p2]) b = fast_ro[p2][o2];
                else if (const std::uint8_t* rp2 = read_region_byte_ptr(a, 1)) b = *rp2;
                val |= Q(b) << (i * 8u);
            }
            return val;
        }
        if (address >= 0x6a0000u && address + N <= 0x6a0000u + NativeDisplayData::kConstantsSize) {
            Q val = 0;
            std::memcpy(&val, NativeDisplayData::kConstants + (address - 0x6a0000u), N);
            return val;
        }
        if constexpr (N == 4) {
            const U jt = NativeDisplayData::lookup_jump_table(address);
            if (jt != 0xffffffffu) return jt;
        }
        if constexpr (N == 1) {
            if (address >= 0x615774u && address < 0x615774u + sizeof(kProjectileStyles))
                return kProjectileStyles[address - 0x615774u];
            if (address >= 0x619a68u && address < 0x619a68u + sizeof(kWeaponStyles))
                return kWeaponStyles[address - 0x619a68u];
            if (address >= 0x65d458u && address < 0x65d458u + sizeof(kWeaponStyles))
                return kWeaponStyles[address - 0x65d458u];
        }
        if (fallback_memory) {
            std::uint8_t buf[8]{};
            if (fallback_memory->read_into(address, buf, N)) {
                Q val = 0;
                std::memcpy(&val, buf, N);
                return val;
            }
        }
        return 0;
    }

    template<unsigned N>
    void store(U address, Q value) noexcept {
        if (address >= kStackBase && address + N <= kStackBase + kStackSize) {
            std::memcpy(stack.data() + (address - kStackBase), &value, N);
            return;
        }
        if (address >= kMemBase && address + N <= kMemEnd) {
            for (unsigned i = 0; i < N; ++i) {
                const U a = address + i;
                const U pg = (a - kMemBase) >> 12;
                std::uint8_t* sp = ensure_scratch_page(pg);
                if (sp) sp[a & 0xfffu] = static_cast<std::uint8_t>(value >> (i * 8u));
            }
        }
    }

    void patch_bytes(U address, const void* src, std::size_t size) noexcept {
        if (!src || size == 0 || address < kMemBase || address + size > kMemEnd) return;
        const auto* bytes = static_cast<const std::uint8_t*>(src);
        std::size_t done = 0;
        while (done < size) {
            const U cur = address + static_cast<U>(done);
            const U pg = (cur - kMemBase) >> 12;
            const U off = cur & 0xfffu;
            const std::size_t chunk = std::min<std::size_t>(size - done, 4096u - off);
            if (std::uint8_t* sp = ensure_scratch_page(pg)) {
                std::memcpy(sp + off, bytes + done, chunk);
            }
            done += chunk;
        }
    }

    template<unsigned N>
    long double floating(U address) const noexcept {
        if constexpr (N == 4) {
            U bits = U(load<4>(address));
            float v; std::memcpy(&v, &bits, 4); return v;
        } else {
            Q bits = load<8>(address);
            double v; std::memcpy(&v, &bits, 8); return v;
        }
    }

    template<unsigned N>
    long double integer(U address) const noexcept {
        if constexpr (N == 2) return std::int16_t(load<N>(address));
        else if constexpr (N == 4) return std::int32_t(load<N>(address));
        else return static_cast<long double>(std::int64_t(load<N>(address)));
    }

    template<unsigned N>
    void fstore(U address, long double number) noexcept {
        if constexpr (N == 4) {
            float v = float(number); U bits; std::memcpy(&bits, &v, 4); store<4>(address, bits);
        } else {
            double v = double(number); Q bits; std::memcpy(&bits, &v, 8); store<8>(address, bits);
        }
    }

    void push(U value) noexcept { reg[4] -= 4; store<4>(reg[4], value); }
    U pop() noexcept { U value = U(load<4>(reg[4])); reg[4] += 4; return value; }
    void fpush(long double value) noexcept { if (stack_size < floating_stack.size()) floating_stack[stack_size++] = value; }
    long double& fp(unsigned index) noexcept { return floating_stack[stack_size - index - 1]; }
    long double fpop() noexcept { auto value = fp(0); --stack_size; return value; }
    long double round_operation(long double value) const noexcept {
        return precision == 24 ? static_cast<long double>(float(value)) : static_cast<long double>(double(value));
    }
    void compare_fpu(long double right) noexcept {
        auto left = fp(0);
        fstatus = std::isnan(left) || std::isnan(right) ? 0x4500u : left < right ? 0x100u : left == right ? 0x4000u : 0;
    }
    U round_integer() noexcept {
        auto value = fp(0);
        switch ((control >> 10) & 3) {
        case 0: value = std::nearbyint(value); break;
        case 1: value = std::floor(value); break;
        case 2: value = std::ceil(value); break;
        case 3: value = std::trunc(value); break;
        }
        return !std::isfinite(value) || value < -2147483648.0L || value >= 2147483648.0L ? 0x80000000u : U(std::int32_t(value));
    }
    U alu(NativeAlu operation, U left, U right, unsigned width) noexcept {
        U mask = width == 32 ? 0xffffffffu : (1u << width) - 1u, sign = 1u << (width - 1);
        left &= mask; right &= mask; U result = 0;
        switch (operation) {
        case NativeAlu::add: { auto n = Q(left) + right; result = U(n) & mask; c = n > mask; o = (~(left ^ right) & (left ^ result) & sign) != 0; break; }
        case NativeAlu::sub: result = (left - right) & mask; c = left < right; o = ((left ^ right) & (left ^ result) & sign) != 0; break;
        case NativeAlu::xor_: result = left ^ right; c = o = false; break;
        case NativeAlu::and_: result = left & right; c = o = false; break;
        case NativeAlu::or_: result = left | right; c = o = false; break;
        case NativeAlu::shl: { auto shift = right & 31; result = (left << shift) & mask; c = shift ? ((left >> (width - shift)) & 1) != 0 : c; o = ((result & sign) != 0) != c; break; }
        case NativeAlu::sar: { auto shift = right & 31; result = U(std::int32_t(left) >> shift) & mask; c = shift ? ((left >> (shift - 1)) & 1) != 0 : c; o = false; break; }
        case NativeAlu::shr: { auto shift = right & 31; result = left >> shift; c = shift ? ((left >> (shift - 1)) & 1) != 0 : c; o = (left & sign) != 0; break; }
        }
        z = result == 0; s = (result & sign) != 0;
        U bits = result & 255; bits ^= bits >> 4; bits ^= bits >> 2; bits ^= bits >> 1; p = (bits & 1) == 0;
        return result;
    }
    void divide(U divisor) noexcept {
        auto denominator = std::int32_t(divisor);
        if (!denominator) return;
        auto dividend = std::int64_t((Q(reg[2]) << 32) | reg[0]);
        reg[0] = U(dividend / denominator);
        reg[2] = U(dividend % denominator);
    }
    [[noreturn]] void fail(const char*) const noexcept { std::abort(); }

    std::size_t read_cstr(U address, char* dst, std::size_t cap) const noexcept {
        std::size_t i = 0;
        while (i + 1 < cap) {
            const auto b = static_cast<std::uint8_t>(load<1>(address + static_cast<U>(i)));
            if (!b) break;
            dst[i++] = static_cast<char>(b);
        }
        dst[i] = 0;
        return i;
    }

    std::string format_buf(U pattern, U arguments) const {
        char fmt[1024];
        const std::size_t flen = read_cstr(pattern, fmt, sizeof(fmt));
        std::string result;
        result.reserve(flen + 32);
        U at = arguments;
        for (std::size_t i = 0; i < flen; ++i) {
            if (fmt[i] != '%') { result += fmt[i]; continue; }
            if (i + 1 < flen && fmt[i + 1] == '%') { result += '%'; ++i; continue; }
            auto start = i;
            while (++i < flen && !std::strchr("diuxXofFeEgGsc", fmt[i])) {}
            if (i == flen) break;
            char spec[64]{};
            const std::size_t slen = std::min<std::size_t>(i - start + 1, sizeof(spec) - 1);
            std::memcpy(spec, fmt + start, slen);
            spec[slen] = 0;
            char output[1024]{};
            const char type = fmt[i];
            if (type == 's') {
                char sbuf[1024];
                read_cstr(U(load<4>(at)), sbuf, sizeof(sbuf));
                std::snprintf(output, sizeof(output), spec, sbuf);
                at += 4;
            } else if (std::strchr("fFeEgG", type)) {
                std::snprintf(output, sizeof(output), spec, double(floating<8>(at)));
                at += 8;
            } else {
                std::snprintf(output, sizeof(output), spec, U(load<4>(at)));
                at += 4;
            }
            result += output;
        }
        return result;
    }

    void external(U entry);
};

void native_display_5e3400(NativeDisplayCtx&);
void native_display_5e4bb0(NativeDisplayCtx&);
void native_display_5e4f70(NativeDisplayCtx&);
void native_display_5e50b0(NativeDisplayCtx&);
void native_display_5e62e0(NativeDisplayCtx&);
void native_display_60dd10(NativeDisplayCtx&);
void native_display_60dd50(NativeDisplayCtx&);
void native_display_60df80(NativeDisplayCtx&);
void native_display_60e900(NativeDisplayCtx&);
void native_display_60ea60(NativeDisplayCtx&);
void native_display_610880(NativeDisplayCtx&);
void native_display_610910(NativeDisplayCtx&);
void native_display_610980(NativeDisplayCtx&);
void native_display_6109c0(NativeDisplayCtx&);
void native_display_610a30(NativeDisplayCtx&);
void native_display_610a60(NativeDisplayCtx&);
void native_display_610ad0(NativeDisplayCtx&);
void native_display_610b40(NativeDisplayCtx&);
void native_display_610b60(NativeDisplayCtx&);
void native_display_610be0(NativeDisplayCtx&);
void native_display_610ec0(NativeDisplayCtx&);
void native_display_610ee0(NativeDisplayCtx&);
void native_display_6113f0(NativeDisplayCtx&);
void native_display_611480(NativeDisplayCtx&);
void native_display_6116c0(NativeDisplayCtx&);
void native_display_611750(NativeDisplayCtx&);
void native_display_611800(NativeDisplayCtx&);
void native_display_611890(NativeDisplayCtx&);
void native_display_611940(NativeDisplayCtx&);
void native_display_611a30(NativeDisplayCtx&);
void native_display_611be0(NativeDisplayCtx&);
void native_display_611d90(NativeDisplayCtx&);
void native_display_611da0(NativeDisplayCtx&);
void native_display_611db0(NativeDisplayCtx&);
void native_display_611ff0(NativeDisplayCtx&);
void native_display_612050(NativeDisplayCtx&);
void native_display_6120b0(NativeDisplayCtx&);
void native_display_612150(NativeDisplayCtx&);
void native_display_6121a0(NativeDisplayCtx&);
void native_display_6121e0(NativeDisplayCtx&);
void native_display_612270(NativeDisplayCtx&);
void native_display_6122c0(NativeDisplayCtx&);
void native_display_612310(NativeDisplayCtx&);
void native_display_612410(NativeDisplayCtx&);
void native_display_612480(NativeDisplayCtx&);
void native_display_6128f0(NativeDisplayCtx&);
void native_display_612b80(NativeDisplayCtx&);
void native_display_613250(NativeDisplayCtx&);
void native_display_613560(NativeDisplayCtx&);
void native_display_614280(NativeDisplayCtx&);
void native_display_6157a0(NativeDisplayCtx&);
void native_display_6168a0(NativeDisplayCtx&);
void native_display_618c30(NativeDisplayCtx&);
void native_display_619a80(NativeDisplayCtx&);
void native_display_619b80(NativeDisplayCtx&);
void native_display_61d0f0(NativeDisplayCtx&);
void native_display_61d180(NativeDisplayCtx&);
void native_display_61d450(NativeDisplayCtx&);
void native_display_61d690(NativeDisplayCtx&);
void native_display_643840(NativeDisplayCtx&);
void native_display_644bb0(NativeDisplayCtx&);
void native_display_652d80(NativeDisplayCtx&);
void native_display_657e00(NativeDisplayCtx&);
void native_display_65c6d0(NativeDisplayCtx&);
void native_display_65cc50(NativeDisplayCtx&);
void native_display_65cd00(NativeDisplayCtx&);
void native_display_65f5f0(NativeDisplayCtx&);
void native_display_65f630(NativeDisplayCtx&);
void native_display_6602e0(NativeDisplayCtx&);
void native_display_6603f0(NativeDisplayCtx&);
} // namespace kaikeidou
