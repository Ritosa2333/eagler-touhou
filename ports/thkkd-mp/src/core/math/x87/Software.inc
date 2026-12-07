/* Derived from Bochs 0126c820e8a694dd3faf22dd01a100bd893cd8e2; adapted as a private header-only x87 subset. Original notices follow. */
#define BX_CPP_INLINE inline
#define BX_CONST64(value) UINT64_C(value)
#define BX_LITTLE_ENDIAN 1
#define BX_HAVE___BUILTIN_CLZ 0
#define BX_HAVE_INT128 0
#define FLOAT128
#define SOFTFLOAT_FAST_DIV64TO32 1
#define USE_estimateDiv128To64
using Bit8u = std::uint8_t;
using Bit16u = std::uint16_t;
using Bit16s = std::int16_t;
using Bit32u = std::uint32_t;
using Bit32s = std::int32_t;
using Bit64u = std::uint64_t;
using Bit64s = std::int64_t;
/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2017 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef softfloat_types_h
#define softfloat_types_h 1


/*----------------------------------------------------------------------------
| Software IEC/IEEE floating-point types.
*----------------------------------------------------------------------------*/
typedef uint16_t float16, bfloat16;
typedef uint32_t float32;
typedef uint64_t float64;

#ifdef BX_LITTLE_ENDIAN
struct uint128 { uint64_t v0, v64; };
struct uint64_extra { uint64_t extra, v; };
struct uint128_extra { uint64_t extra; struct uint128 v; };
#else
struct uint128 { uint64_t v64, v0; };
struct uint64_extra { uint64_t v, extra; };
struct uint128_extra { struct uint128 v; uint64_t extra; };
#endif

/*----------------------------------------------------------------------------
| Types used to pass 16-bit, 32-bit, 64-bit, and 128-bit floating-point
| arguments and results to/from functions.  These types must be exactly
| 16 bits, 32 bits, 64 bits, and 128 bits in size, respectively.
*----------------------------------------------------------------------------*/
struct f16_t {
    uint16_t v;
#ifdef __cplusplus
    f16_t(uint16_t v16): v(v16) {}
    operator uint16_t() const { return v; }
#endif
};

struct f32_t {
    union {
      uint32_t v;
      float f;
    } u;
#ifdef __cplusplus
    f32_t(uint32_t v32) { u.v = v32; }
    f32_t(float f32) { u.f = f32; }
    operator uint32_t() const { return u.v; }
    operator float() const { return u.f; }
#endif
};

struct f64_t {
    union {
      uint64_t v;
      double f;
    } u;
#ifdef __cplusplus
    f64_t(uint64_t v64) { u.v = v64; }
    f64_t(double f64) { u.f = f64; }
    operator uint64_t() const { return u.v; }
    operator double() const { return u.f; }
#endif
};

typedef uint128 float128_t;

/*----------------------------------------------------------------------------
| The format of an 80-bit extended floating-point number in memory.  This
| structure must contain a 16-bit field named 'signExp' and a 64-bit field
| named 'signif'.
*----------------------------------------------------------------------------*/

#ifdef BX_LITTLE_ENDIAN
struct extFloat80M {
  uint64_t signif;
  uint16_t signExp;
};
#else
struct extFloat80M {
  uint16_t signExp;
  uint64_t signif;
};
#endif

/*----------------------------------------------------------------------------
| The type used to pass 80-bit extended floating-point arguments and
| results to/from functions.  This type must have size identical to
| 'struct extFloat80M'.  Type 'extFloat80_t' can be defined as an alias for
| 'struct extFloat80M'.  Alternatively, if a platform has "native" support
| for IEEE-Standard 80-bit extended floating-point, it may be possible,
| if desired, to define 'extFloat80_t' as an alias for the native type
| (presumably either 'long double' or a nonstandard compiler-intrinsic type).
| In that case, the 'signif' and 'signExp' fields of 'struct extFloat80M'
| must align exactly with the locations in memory of the sign, exponent, and
| significand of the native type.
*----------------------------------------------------------------------------*/
typedef struct extFloat80M extFloat80_t, floatx80;

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef primitiveTypes_h
#define primitiveTypes_h 1


/*----------------------------------------------------------------------------
| These macros are used to isolate the differences in word order between big-
| endian and little-endian platforms.
*----------------------------------------------------------------------------*/
#ifdef BX_LITTLE_ENDIAN
#define wordIncr 1
#define indexWord(total, n) (n)
#define indexWordHi(total) ((total) - 1)
#define indexWordLo(total) 0
#define indexMultiword(total, m, n) (n)
#define indexMultiwordHi(total, n) ((total) - (n))
#define indexMultiwordLo(total, n) 0
#define indexMultiwordHiBut(total, n) (n)
#define indexMultiwordLoBut(total, n) 0
#define INIT_UINTM4(v3, v2, v1, v0) { v0, v1, v2, v3 }
#else
#define wordIncr -1
#define indexWord(total, n) ((total) - 1 - (n))
#define indexWordHi(total) 0
#define indexWordLo(total) ((total) - 1)
#define indexMultiword(total, m, n) ((total) - 1 - (m))
#define indexMultiwordHi(total, n) 0
#define indexMultiwordLo(total, n) ((total) - (n))
#define indexMultiwordHiBut(total, n) 0
#define indexMultiwordLoBut(total, n) (n)
#define INIT_UINTM4(v3, v2, v1, v0) { v3, v2, v1, v0 }
#endif

#endif


/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2017 The Regents of the University of California.  All rights
reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef opts_GCC_h
#define opts_GCC_h 1


// enable the optimizations according to the compiler features detected by configure
#if BX_HAVE___BUILTIN_CLZ
#define SOFTFLOAT_BUILTIN_CLZ 1
#endif

#if BX_HAVE_INT128
#define SOFTFLOAT_INTRINSIC_INT128 1
#endif

#ifdef SOFTFLOAT_BUILTIN_CLZ

BX_CPP_INLINE uint8_t softfloat_countLeadingZeros16(uint16_t a)
    { return a ? __builtin_clz(a) - 16 : 16; }
#define softfloat_countLeadingZeros16 softfloat_countLeadingZeros16

BX_CPP_INLINE uint8_t softfloat_countLeadingZeros32(uint32_t a)
    { return a ? __builtin_clz(a) : 32; }
#define softfloat_countLeadingZeros32 softfloat_countLeadingZeros32

BX_CPP_INLINE uint8_t softfloat_countLeadingZeros64(uint64_t a)
    { return a ? __builtin_clzll(a) : 64; }
#define softfloat_countLeadingZeros64 softfloat_countLeadingZeros64

#endif

#ifdef SOFTFLOAT_INTRINSIC_INT128

BX_CPP_INLINE struct uint128 softfloat_mul64ByShifted32To128(uint64_t a, uint32_t b)
{
    unsigned __int128 ui = (unsigned __int128) a * ((uint64_t) b<<32);
    struct uint128 z;
    z.v0  = (uint64_t) ui;
    z.v64 = (uint64_t) (ui>>64);
    return z;
}
#define softfloat_mul64ByShifted32To128 softfloat_mul64ByShifted32To128

BX_CPP_INLINE struct uint128 softfloat_mul64To128(uint64_t a, uint64_t b)
{
    unsigned __int128 ui = (unsigned __int128) a * b;
    struct uint128 z;
    z.v0  = (uint64_t) ui;
    z.v64 = (uint64_t) (ui>>64);
    return z;
}
#define softfloat_mul64To128 softfloat_mul64To128

BX_CPP_INLINE
struct uint128 softfloat_mul128By32(uint64_t a64, uint64_t a0, uint32_t b)
{
    unsigned __int128 ui = ((unsigned __int128) a64<<64 | a0) * b;
    struct uint128 z;
    z.v0  = (uint64_t) ui;
    z.v64 = (uint64_t) (ui>>64);
    return z;
}
#define softfloat_mul128By32 softfloat_mul128By32

BX_CPP_INLINE
void
 softfloat_mul128To256M(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0, uint64_t *zPtr)
{
    unsigned __int128 z0, mid1, mid, z128;
    z0 = (unsigned __int128) a0 * b0;
    mid1 = (unsigned __int128) a64 * b0;
    mid = mid1 + (unsigned __int128) a0 * b64;
    z128 = (unsigned __int128) a64 * b64;
    z128 += (unsigned __int128) (mid < mid1)<<64 | mid>>64;
    mid <<= 64;
    z0 += mid;
    z128 += (z0 < mid);
    zPtr[indexWord(4, 0)] = z0;
    zPtr[indexWord(4, 1)] = z0>>64;
    zPtr[indexWord(4, 2)] = z128;
    zPtr[indexWord(4, 3)] = z128>>64;
}
#define softfloat_mul128To256M softfloat_mul128To256M

#endif

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016, 2017 The Regents of the
University of California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef primitives_h
#define primitives_h 1


#ifndef softfloat_shortShiftRightJam64
/*----------------------------------------------------------------------------
| Shifts 'a' right by the number of bits given in 'dist', which must be in
| the range 1 to 63.  If any nonzero bits are shifted off, they are "jammed"
| into the least-significant bit of the shifted value by setting the least-
| significant bit to 1.  This shifted-and-jammed value is returned.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
uint64_t softfloat_shortShiftRightJam64(uint64_t a, uint8_t dist)
{
    return a>>dist | ((a & (((uint64_t) 1<<dist) - 1)) != 0);
}
#endif

#ifndef softfloat_shiftRightJam32
/*----------------------------------------------------------------------------
| Shifts 'a' right by the number of bits given in 'dist', which must not
| be zero.  If any nonzero bits are shifted off, they are "jammed" into the
| least-significant bit of the shifted value by setting the least-significant
| bit to 1.  This shifted-and-jammed value is returned.
|   The value of 'dist' can be arbitrarily large.  In particular, if 'dist' is
| greater than 32, the result will be either 0 or 1, depending on whether 'a'
| is zero or nonzero.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint32_t softfloat_shiftRightJam32(uint32_t a, uint16_t dist)
{
    return (dist < 31) ? a>>dist | ((uint32_t) (a<<(-dist & 31)) != 0) : (a != 0);
}
#endif

#ifndef softfloat_shiftRightJam64
/*----------------------------------------------------------------------------
| Shifts 'a' right by the number of bits given in 'dist', which must not
| be zero.  If any nonzero bits are shifted off, they are "jammed" into the
| least-significant bit of the shifted value by setting the least-significant
| bit to 1.  This shifted-and-jammed value is returned.
|   The value of 'dist' can be arbitrarily large.  In particular, if 'dist' is
| greater than 64, the result will be either 0 or 1, depending on whether 'a'
| is zero or nonzero.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint64_t softfloat_shiftRightJam64(uint64_t a, uint32_t dist)
{
    return (dist < 63) ? a>>dist | ((uint64_t) (a<<(-dist & 63)) != 0) : (a != 0);
}
#endif

/*----------------------------------------------------------------------------
| A constant table that translates an 8-bit unsigned integer (the array index)
| into the number of leading 0 bits before the most-significant 1 of that
| integer.  For integer zero (index 0), the corresponding table element is 8.
*----------------------------------------------------------------------------*/
#ifndef SOFTFLOAT_BUILTIN_CLZ
extern const uint_least8_t softfloat_countLeadingZeros8[256];
#endif

#ifndef softfloat_countLeadingZeros16
/*----------------------------------------------------------------------------
| Returns the number of leading 0 bits before the most-significant 1 bit of
| 'a'.  If 'a' is zero, 16 is returned.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint8_t softfloat_countLeadingZeros16(uint16_t a)
{
    uint8_t count = 8;
    if (0x100 <= a) {
        count = 0;
        a >>= 8;
    }
    count += softfloat_countLeadingZeros8[a];
    return count;
}
#endif

#ifndef softfloat_countLeadingZeros32
/*----------------------------------------------------------------------------
| Returns the number of leading 0 bits before the most-significant 1 bit of
| 'a'.  If 'a' is zero, 32 is returned.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint8_t softfloat_countLeadingZeros32(uint32_t a)
{
    uint8_t count = 0;
    if (a < 0x10000) {
        count = 16;
        a <<= 16;
    }
    if (a < 0x1000000) {
        count += 8;
        a <<= 8;
    }
    count += softfloat_countLeadingZeros8[a>>24];
    return count;
}
#endif

#ifndef softfloat_countLeadingZeros64
/*----------------------------------------------------------------------------
| Returns the number of leading 0 bits before the most-significant 1 bit of
| 'a'.  If 'a' is zero, 64 is returned.
*----------------------------------------------------------------------------*/
uint8_t softfloat_countLeadingZeros64(uint64_t a);
#endif

extern const uint16_t softfloat_approxRecip_1k0s[16];
extern const uint16_t softfloat_approxRecip_1k1s[16];

#ifndef softfloat_approxRecip32_1
/*----------------------------------------------------------------------------
| Returns an approximation to the reciprocal of the number represented by 'a',
| where 'a' is interpreted as an unsigned fixed-point number with one integer
| bit and 31 fraction bits.  The 'a' input must be "normalized", meaning that
| its most-significant bit (bit 31) must be 1.  Thus, if A is the value of
| the fixed-point interpretation of 'a', then 1 <= A < 2.  The returned value
| is interpreted as a pure unsigned fraction, having no integer bits and 32
| fraction bits.  The approximation returned is never greater than the true
| reciprocal 1/A, and it differs from the true reciprocal by at most 2.006 ulp
| (units in the last place).
*----------------------------------------------------------------------------*/
#ifdef SOFTFLOAT_FAST_DIV64TO32
#define softfloat_approxRecip32_1(a) ((uint32_t) (UINT64_C(0x7FFFFFFFFFFFFFFF) / (uint32_t) (a)))
#endif
#endif

extern const uint16_t softfloat_approxRecipSqrt_1k0s[16];
extern const uint16_t softfloat_approxRecipSqrt_1k1s[16];

#ifndef softfloat_approxRecipSqrt32_1
/*----------------------------------------------------------------------------
| Returns an approximation to the reciprocal of the square root of the number
| represented by 'a', where 'a' is interpreted as an unsigned fixed-point
| number either with one integer bit and 31 fraction bits or with two integer
| bits and 30 fraction bits.  The format of 'a' is determined by 'oddExpA',
| which must be either 0 or 1.  If 'oddExpA' is 1, 'a' is interpreted as
| having one integer bit, and if 'oddExpA' is 0, 'a' is interpreted as having
| two integer bits.  The 'a' input must be "normalized", meaning that its
| most-significant bit (bit 31) must be 1.  Thus, if A is the value of the
| fixed-point interpretation of 'a', it follows that 1 <= A < 2 when 'oddExpA'
| is 1, and 2 <= A < 4 when 'oddExpA' is 0.
|   The returned value is interpreted as a pure unsigned fraction, having
| no integer bits and 32 fraction bits.  The approximation returned is never
| greater than the true reciprocal 1/sqrt(A), and it differs from the true
| reciprocal by at most 2.06 ulp (units in the last place).  The approximation
| returned is also always within the range 0.5 to 1; thus, the most-
| significant bit of the result is always set.
*----------------------------------------------------------------------------*/
uint32_t softfloat_approxRecipSqrt32_1(unsigned int oddExpA, uint32_t a);
#endif

#ifndef softfloat_eq128
/*----------------------------------------------------------------------------
| Returns true if the 128-bit unsigned integer formed by concatenating 'a64'
| and 'a0' is equal to the 128-bit unsigned integer formed by concatenating
| 'b64' and 'b0'.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
bool softfloat_eq128(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0)
{
    return (a64 == b64) && (a0 == b0);
}
#endif

#ifndef softfloat_le128
/*----------------------------------------------------------------------------
| Returns true if the 128-bit unsigned integer formed by concatenating 'a64'
| and 'a0' is less than or equal to the 128-bit unsigned integer formed by
| concatenating 'b64' and 'b0'.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
bool softfloat_le128(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0)
{
    return (a64 < b64) || ((a64 == b64) && (a0 <= b0));
}
#endif

#ifndef softfloat_lt128
/*----------------------------------------------------------------------------
| Returns true if the 128-bit unsigned integer formed by concatenating 'a64'
| and 'a0' is less than the 128-bit unsigned integer formed by concatenating
| 'b64' and 'b0'.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
bool softfloat_lt128(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0)
{
    return (a64 < b64) || ((a64 == b64) && (a0 < b0));
}
#endif

#ifndef softfloat_shortShiftLeft128
/*----------------------------------------------------------------------------
| Shifts the 128 bits formed by concatenating 'a64' and 'a0' left by the
| number of bits given in 'dist', which must be in the range 1 to 63.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_shortShiftLeft128(uint64_t a64, uint64_t a0, uint8_t dist)
{
    struct uint128 z;
    z.v64 = a64<<dist | a0>>(-dist & 63);
    z.v0 = a0<<dist;
    return z;
}
#endif

#ifndef softfloat_shortShiftRight128
/*----------------------------------------------------------------------------
| Shifts the 128 bits formed by concatenating 'a64' and 'a0' right by the
| number of bits given in 'dist', which must be in the range 1 to 63.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_shortShiftRight128(uint64_t a64, uint64_t a0, uint8_t dist)
{
    struct uint128 z;
    z.v64 = a64>>dist;
    z.v0 = a64<<(-dist & 63) | a0>>dist;
    return z;
}
#endif

#ifndef softfloat_shortShiftRightJam64Extra
/*----------------------------------------------------------------------------
| This function is the same as 'softfloat_shiftRightJam64Extra' (below),
| except that 'dist' must be in the range 1 to 63.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint64_extra softfloat_shortShiftRightJam64Extra(uint64_t a, uint64_t extra, uint8_t dist)
{
    struct uint64_extra z;
    z.v = a>>dist;
    z.extra = a<<(-dist & 63) | (extra != 0);
    return z;
}
#endif

#ifndef softfloat_shortShiftRightJam128
/*----------------------------------------------------------------------------
| Shifts the 128 bits formed by concatenating 'a64' and 'a0' right by the
| number of bits given in 'dist', which must be in the range 1 to 63.  If any
| nonzero bits are shifted off, they are "jammed" into the least-significant
| bit of the shifted value by setting the least-significant bit to 1.  This
| shifted-and-jammed value is returned.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_shortShiftRightJam128(uint64_t a64, uint64_t a0, uint8_t dist)
{
    uint8_t negDist = -dist;
    struct uint128 z;
    z.v64 = a64>>dist;
    z.v0 =
        a64<<(negDist & 63) | a0>>dist
            | ((uint64_t) (a0<<(negDist & 63)) != 0);
    return z;
}
#endif

#ifndef softfloat_shortShiftRightJam128Extra
/*----------------------------------------------------------------------------
| This function is the same as 'softfloat_shiftRightJam128Extra' (below),
| except that 'dist' must be in the range 1 to 63.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128_extra softfloat_shortShiftRightJam128Extra(uint64_t a64, uint64_t a0, uint64_t extra, uint8_t dist)
{
    uint8_t negDist = -dist;
    struct uint128_extra z;
    z.v.v64 = a64>>dist;
    z.v.v0 = a64<<(negDist & 63) | a0>>dist;
    z.extra = a0<<(negDist & 63) | (extra != 0);
    return z;
}
#endif

#ifndef softfloat_shiftRightJam64Extra
/*----------------------------------------------------------------------------
| Shifts the 128 bits formed by concatenating 'a' and 'extra' right by 64
| _plus_ the number of bits given in 'dist', which must not be zero.  This
| shifted value is at most 64 nonzero bits and is returned in the 'v' field
| of the 'struct uint64_extra' result.  The 64-bit 'extra' field of the result
| contains a value formed as follows from the bits that were shifted off:  The
| _last_ bit shifted off is the most-significant bit of the 'extra' field, and
| the other 63 bits of the 'extra' field are all zero if and only if _all_but_
| _the_last_ bits shifted off were all zero.
|   (This function makes more sense if 'a' and 'extra' are considered to form
| an unsigned fixed-point number with binary point between 'a' and 'extra'.
| This fixed-point value is shifted right by the number of bits given in
| 'dist', and the integer part of this shifted value is returned in the 'v'
| field of the result.  The fractional part of the shifted value is modified
| as described above and returned in the 'extra' field of the result.)
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint64_extra
 softfloat_shiftRightJam64Extra(uint64_t a, uint64_t extra, uint32_t dist)
{
    struct uint64_extra z;
    if (dist < 64) {
        z.v = a>>dist;
        z.extra = a<<(-dist & 63);
    } else {
        z.v = 0;
        z.extra = (dist == 64) ? a : (a != 0);
    }
    z.extra |= (extra != 0);
    return z;
}
#endif

#ifndef softfloat_shiftRightJam128
/*----------------------------------------------------------------------------
| Shifts the 128 bits formed by concatenating 'a64' and 'a0' right by the
| number of bits given in 'dist', which must not be zero.  If any nonzero bits
| are shifted off, they are "jammed" into the least-significant bit of the
| shifted value by setting the least-significant bit to 1.  This shifted-and-
| jammed value is returned.
|   The value of 'dist' can be arbitrarily large.  In particular, if 'dist' is
| greater than 128, the result will be either 0 or 1, depending on whether the
| original 128 bits are all zeros.
*----------------------------------------------------------------------------*/
struct uint128
 softfloat_shiftRightJam128(uint64_t a64, uint64_t a0, uint32_t dist);
#endif

#ifndef softfloat_shiftRightJam128Extra
/*----------------------------------------------------------------------------
| Shifts the 192 bits formed by concatenating 'a64', 'a0', and 'extra' right
| by 64 _plus_ the number of bits given in 'dist', which must not be zero.
| This shifted value is at most 128 nonzero bits and is returned in the 'v'
| field of the 'struct uint128_extra' result.  The 64-bit 'extra' field of the
| result contains a value formed as follows from the bits that were shifted
| off:  The _last_ bit shifted off is the most-significant bit of the 'extra'
| field, and the other 63 bits of the 'extra' field are all zero if and only
| if _all_but_the_last_ bits shifted off were all zero.
|   (This function makes more sense if 'a64', 'a0', and 'extra' are considered
| to form an unsigned fixed-point number with binary point between 'a0' and
| 'extra'.  This fixed-point value is shifted right by the number of bits
| given in 'dist', and the integer part of this shifted value is returned
| in the 'v' field of the result.  The fractional part of the shifted value
| is modified as described above and returned in the 'extra' field of the
| result.)
*----------------------------------------------------------------------------*/
struct uint128_extra
 softfloat_shiftRightJam128Extra(uint64_t a64, uint64_t a0, uint64_t extra, uint32_t dist);
#endif

#ifndef softfloat_shiftRightJam256M
/*----------------------------------------------------------------------------
| Shifts the 256-bit unsigned integer pointed to by 'aPtr' right by the number
| of bits given in 'dist', which must not be zero.  If any nonzero bits are
| shifted off, they are "jammed" into the least-significant bit of the shifted
| value by setting the least-significant bit to 1.  This shifted-and-jammed
| value is stored at the location pointed to by 'zPtr'.  Each of 'aPtr' and
| 'zPtr' points to an array of four 64-bit elements that concatenate in the
| platform's normal endian order to form a 256-bit integer.
|   The value of 'dist' can be arbitrarily large.  In particular, if 'dist'
| is greater than 256, the stored result will be either 0 or 1, depending on
| whether the original 256 bits are all zeros.
*----------------------------------------------------------------------------*/
void
 softfloat_shiftRightJam256M(const uint64_t *aPtr, uint32_t dist, uint64_t *zPtr);
#endif

#ifndef softfloat_add128
/*----------------------------------------------------------------------------
| Returns the sum of the 128-bit integer formed by concatenating 'a64' and
| 'a0' and the 128-bit integer formed by concatenating 'b64' and 'b0'.  The
| addition is modulo 2^128, so any carry out is lost.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_add128(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0)
{
    struct uint128 z;
    z.v0 = a0 + b0;
    z.v64 = a64 + b64 + (z.v0 < a0);
    return z;
}
#endif

#ifndef softfloat_add256M
/*----------------------------------------------------------------------------
| Adds the two 256-bit integers pointed to by 'aPtr' and 'bPtr'.  The addition
| is modulo 2^256, so any carry out is lost.  The sum is stored at the
| location pointed to by 'zPtr'.  Each of 'aPtr', 'bPtr', and 'zPtr' points to
| an array of four 64-bit elements that concatenate in the platform's normal
| endian order to form a 256-bit integer.
*----------------------------------------------------------------------------*/
void
 softfloat_add256M(const uint64_t *aPtr, const uint64_t *bPtr, uint64_t *zPtr);
#endif

#ifndef softfloat_sub128
/*----------------------------------------------------------------------------
| Returns the difference of the 128-bit integer formed by concatenating 'a64'
| and 'a0' and the 128-bit integer formed by concatenating 'b64' and 'b0'.
| The subtraction is modulo 2^128, so any borrow out (carry out) is lost.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_sub128(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0)
{
    struct uint128 z;
    z.v0 = a0 - b0;
    z.v64 = a64 - b64;
    z.v64 -= (a0 < b0);
    return z;
}
#endif

#ifndef softfloat_sub256M
/*----------------------------------------------------------------------------
| Subtracts the 256-bit integer pointed to by 'bPtr' from the 256-bit integer
| pointed to by 'aPtr'.  The addition is modulo 2^256, so any borrow out
| (carry out) is lost.  The difference is stored at the location pointed to
| by 'zPtr'.  Each of 'aPtr', 'bPtr', and 'zPtr' points to an array of four
| 64-bit elements that concatenate in the platform's normal endian order to
| form a 256-bit integer.
*----------------------------------------------------------------------------*/
void
 softfloat_sub256M(const uint64_t *aPtr, const uint64_t *bPtr, uint64_t *zPtr);
#endif

#ifndef softfloat_mul64ByShifted32To128
/*----------------------------------------------------------------------------
| Returns the 128-bit product of 'a', 'b', and 2^32.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE struct uint128 softfloat_mul64ByShifted32To128(uint64_t a, uint32_t b)
{
    uint64_t mid;
    struct uint128 z;
    mid = (uint64_t) (uint32_t) a * b;
    z.v0 = mid<<32;
    z.v64 = (uint64_t) (uint32_t) (a>>32) * b + (mid>>32);
    return z;
}
#endif

#ifndef softfloat_mul64To128
/*----------------------------------------------------------------------------
| Returns the 128-bit product of 'a' and 'b'.
*----------------------------------------------------------------------------*/
struct uint128 softfloat_mul64To128(uint64_t a, uint64_t b);
#endif

#ifndef softfloat_mul128By32
/*----------------------------------------------------------------------------
| Returns the product of the 128-bit integer formed by concatenating 'a64' and
| 'a0', multiplied by 'b'.  The multiplication is modulo 2^128; any overflow
| bits are discarded.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE
struct uint128 softfloat_mul128By32(uint64_t a64, uint64_t a0, uint32_t b)
{
    struct uint128 z;
    uint64_t mid;
    uint32_t carry;
    z.v0 = a0 * b;
    mid = (uint64_t) (uint32_t) (a0>>32) * b;
    carry = (uint32_t) ((uint32_t) (z.v0>>32) - (uint32_t) mid);
    z.v64 = a64 * b + (uint32_t) ((mid + carry)>>32);
    return z;
}
#endif

#ifndef softfloat_mul128To256M
/*----------------------------------------------------------------------------
| Multiplies the 128-bit unsigned integer formed by concatenating 'a64' and
| 'a0' by the 128-bit unsigned integer formed by concatenating 'b64' and
| 'b0'.  The 256-bit product is stored at the location pointed to by 'zPtr'.
| Argument 'zPtr' points to an array of four 64-bit elements that concatenate
| in the platform's normal endian order to form a 256-bit integer.
*----------------------------------------------------------------------------*/
void
 softfloat_mul128To256M(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0, uint64_t *zPtr);
#endif

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016, 2017 The Regents of the
University of California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef internals_h
#define internals_h 1

//#include "primitives.h"

struct softfloat_status_t;

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
uint8_t  softfloat_roundToUI8(bool, uint32_t, uint8_t, bool, bool, struct softfloat_status_t *);
uint16_t softfloat_roundToUI16(bool, uint32_t, uint8_t, bool, struct softfloat_status_t *);
uint32_t softfloat_roundToUI32(bool, uint64_t, uint8_t, bool, struct softfloat_status_t *);
uint64_t softfloat_roundToUI64(bool, uint64_t, uint64_t, uint8_t, bool, struct softfloat_status_t *);

int8_t  softfloat_roundToI8(bool, uint32_t, uint8_t, bool, bool, struct softfloat_status_t *);
int16_t softfloat_roundToI16(bool, uint32_t, uint8_t, bool, struct softfloat_status_t *);
int32_t softfloat_roundToI32(bool, uint64_t, uint8_t, bool, struct softfloat_status_t *);
int64_t softfloat_roundToI64(bool, uint64_t, uint64_t, uint8_t, bool, struct softfloat_status_t *);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
#define signF16UI(a) ((bool) ((uint16_t) (a)>>15))
#define expF16UI(a) ((int8_t) ((a)>>10) & 0x1F)
#define fracF16UI(a) ((a) & 0x03FF)
#define packToF16UI(sign, exp, sig) (((uint16_t) (sign)<<15) + ((uint16_t) (exp)<<10) + (sig))

#define isNaNF16UI(a) (((~(a) & 0x7C00) == 0) && ((a) & 0x03FF))

struct exp8_sig16 { int8_t exp; uint16_t sig; };
struct exp8_sig16 softfloat_normSubnormalF16Sig(uint16_t);

float16 softfloat_roundPackToF16(bool, int16_t, uint16_t, struct softfloat_status_t *);
float16 softfloat_normRoundPackToF16(bool, int16_t, uint16_t, struct softfloat_status_t *);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
#define signF32UI(a) ((bool) ((uint32_t) (a)>>31))
#define expF32UI(a) ((int16_t) ((a)>>23) & 0xFF)
#define fracF32UI(a) ((a) & 0x007FFFFF)
#define packToF32UI(sign, exp, sig) (((uint32_t) (sign)<<31) + ((uint32_t) (exp)<<23) + (uint32_t)(sig))

#define isNaNF32UI(a) (((~(a) & 0x7F800000) == 0) && ((a) & 0x007FFFFF))

struct exp16_sig32 { int16_t exp; uint32_t sig; };
struct exp16_sig32 softfloat_normSubnormalF32Sig(uint32_t);

float32 softfloat_roundPackToF32(bool, int16_t, uint32_t, struct softfloat_status_t *);
float32 softfloat_normRoundPackToF32(bool, int16_t, uint32_t, struct softfloat_status_t *);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
#define signF64UI(a) ((bool) ((uint64_t) (a)>>63))
#define expF64UI(a) ((int16_t) ((a)>>52) & 0x7FF)
#define fracF64UI(a) ((a) & UINT64_C(0x000FFFFFFFFFFFFF))
#define packToF64UI(sign, exp, sig) ((uint64_t) (((uint64_t) (sign)<<63) + ((uint64_t) (exp)<<52) + (sig)))

#define isNaNF64UI(a) (((~(a) & UINT64_C(0x7FF0000000000000)) == 0) && ((a) & UINT64_C(0x000FFFFFFFFFFFFF)))

struct exp16_sig64 { int16_t exp; uint64_t sig; };
struct exp16_sig64 softfloat_normSubnormalF64Sig(uint64_t);

float64 softfloat_roundPackToF64(bool, int16_t, uint64_t, struct softfloat_status_t *);
float64 softfloat_normRoundPackToF64(bool, int16_t, uint64_t, struct softfloat_status_t *);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
#define signExtF80UI64(a64) ((bool) ((uint16_t) (a64)>>15))
#define expExtF80UI64(a64) ((a64) & 0x7FFF)
#define packToExtF80UI64(sign, exp) ((uint16_t) (sign)<<15 | (exp))

#define isNaNExtF80UI(a64, a0) ((((a64) & 0x7FFF) == 0x7FFF) && ((a0) & UINT64_C(0x7FFFFFFFFFFFFFFF)))

extFloat80_t packToExtF80(bool, uint16_t, uint64_t);
extFloat80_t packToExtF80(uint16_t, uint64_t);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/

struct exp32_sig64 { int32_t exp; uint64_t sig; };
struct exp32_sig64 softfloat_normSubnormalExtF80Sig(uint64_t);

extFloat80_t
 softfloat_roundPackToExtF80(bool, int32_t, uint64_t, uint64_t, uint8_t roundingPrecision, uint8_t roundingMode, struct softfloat_status_t *);
extFloat80_t
 softfloat_roundPackToExtF80(bool, int32_t, uint64_t, uint64_t, uint8_t roundingPrecision, struct softfloat_status_t *);
extFloat80_t
 softfloat_normRoundPackToExtF80(bool, int32_t, uint64_t, uint64_t, uint8_t, struct softfloat_status_t *);

/*----------------------------------------------------------------------------
*----------------------------------------------------------------------------*/
#define signF128UI64(a64) ((bool) ((uint64_t) (a64)>>63))
#define expF128UI64(a64) ((int32_t) ((a64)>>48) & 0x7FFF)
#define fracF128UI64(a64) ((a64) & UINT64_C(0x0000FFFFFFFFFFFF))
#define packToF128UI64(sign, exp, sig64) (((uint64_t) (sign)<<63) + ((uint64_t) (exp)<<48) + (sig64))

#define isNaNF128UI(a64, a0) (((~(a64) & UINT64_C(0x7FFF000000000000)) == 0) && (a0 || ((a64) & UINT64_C(0x0000FFFFFFFFFFFF))))

struct exp32_sig128 { int32_t exp; struct uint128 sig; };
struct exp32_sig128 softfloat_normSubnormalF128Sig(uint64_t, uint64_t);

float128_t
 softfloat_roundPackToF128(bool, int32_t, uint64_t, uint64_t, uint64_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t
 softfloat_roundPackToF128(bool, int32_t, uint64_t, uint64_t, uint64_t, uint8_t roundingMode, struct softfloat_status_t *);
float128_t
 softfloat_roundPackToF128(bool, int32_t, uint64_t, uint64_t, uint64_t, struct softfloat_status_t *);
float128_t
 softfloat_normRoundPackToF128(bool, int32_t, uint64_t, uint64_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t
 softfloat_normRoundPackToF128(bool, int32_t, uint64_t, uint64_t, uint8_t roundingMode, struct softfloat_status_t *);
float128_t
 softfloat_normRoundPackToF128(bool, int32_t, uint64_t, uint64_t, struct softfloat_status_t *);

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016, 2017 The Regents of the
University of California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef softfloat_extra_h
#define softfloat_extra_h 1


// ======= float16 ======= //

BX_CPP_INLINE bool f16_sign(float16 a)
{
    return signF16UI(a);
}

BX_CPP_INLINE int8_t f16_exp(float16 a)
{
    return expF16UI(a);
}

BX_CPP_INLINE uint16_t f16_fraction(float16 a)
{
    return fracF16UI(a);
}

BX_CPP_INLINE float16 f16_denormal_to_zero(float16 a)
{
    if (! expF16UI(a) && fracF16UI(a))
        return a & 0x8000;
    return a;
}

// ======= float32 ======= //

BX_CPP_INLINE bool f32_sign(float32 a)
{
    return signF32UI(a);
}

BX_CPP_INLINE int16_t f32_exp(float32 a)
{
    return expF32UI(a);
}

BX_CPP_INLINE uint32_t f32_fraction(float32 a)
{
    return fracF32UI(a);
}

BX_CPP_INLINE float32 f32_denormal_to_zero(float32 a)
{
    if (! expF32UI(a) && fracF32UI(a))
        return a & 0x80000000;
    return a;
}

// ======= float64 ======= //

BX_CPP_INLINE bool f64_sign(float64 a)
{
    return signF64UI(a);
}

BX_CPP_INLINE int16_t f64_exp(float64 a)
{
    return expF64UI(a);
}

BX_CPP_INLINE uint64_t f64_fraction(float64 a)
{
    return fracF64UI(a);
}

BX_CPP_INLINE float64 f64_denormal_to_zero(float64 a)
{
    if (! expF64UI(a) && fracF64UI(a))
        return a & ((uint64_t)(1) << 63);
    return a;
}

// ======= floatx80 ======= //

BX_CPP_INLINE bool extF80_isUnsupported(extFloat80_t a)
{
    return ((a.signExp & 0x7FFF) && !(a.signif & BX_CONST64(0x8000000000000000)));
}

BX_CPP_INLINE bool extF80_sign(extFloat80_t a)
{
    return signExtF80UI64(a.signExp);
}

BX_CPP_INLINE int16_t extF80_exp(extFloat80_t a)
{
    return expExtF80UI64(a.signExp);
}

BX_CPP_INLINE uint64_t extF80_fraction(extFloat80_t a)
{
    return a.signif;
}

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016, 2017 The Regents of the
University of California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

/*============================================================================
| Note:  If SoftFloat is made available as a general library for programs to
| use, it is strongly recommended that a platform-specific version of this
| header, "softfloat.h", be created that folds in "softfloat_types.h" and that
| eliminates all dependencies on compile-time macros.
*============================================================================*/

#ifndef softfloat_h
#define softfloat_h 1



struct softfloat_status_t
{
    uint8_t softfloat_roundingMode;
    uint8_t softfloat_exceptionMasks;
    uint8_t softfloat_suppressException;

    bool softfloat_denormals_are_zeros;
    bool softfloat_flush_underflow_to_zero;

    /*----------------------------------------------------------------------------
    | Rounding precision for 80-bit extended double-precision floating-point.
    | Valid values are 32, 64, and 80.  A value in 83..127 additionally clamps
    | float128_t results to a (value - 16) bit significand (83 => 67-bit, the
    | internal extended-precision format of the P5/P6 x87 real microcode)
    *----------------------------------------------------------------------------*/
    uint8_t extF80_roundingPrecision;

    int16_t softfloat_exceptionFlags;
};

/*----------------------------------------------------------------------------
| Software floating-point rounding mode.
*----------------------------------------------------------------------------*/
enum {
    softfloat_round_near_even   = 0,
    softfloat_round_min         = 1,
    softfloat_round_down        = softfloat_round_min,
    softfloat_round_max         = 2,
    softfloat_round_up          = softfloat_round_max,
    softfloat_round_minMag      = 3,
    softfloat_round_to_zero     = softfloat_round_minMag,
    softfloat_round_near_maxMag = 4,
    softfloat_round_odd         = 6  // round to odd, used by the ACE/OCP FP8 format converts and the x87 transcendentals' closing float128 operations, to match softfloat3e original definition
};

/*----------------------------------------------------------------------------
| Software floating-point exception flags.
*----------------------------------------------------------------------------*/
enum softfloat_exception_flag_t {
    softfloat_flag_invalid   = 0x01,
    softfloat_flag_denormal  = 0x02,
    softfloat_flag_divbyzero = 0x04,
    softfloat_flag_infinite  = softfloat_flag_divbyzero,
    softfloat_flag_overflow  = 0x08,
    softfloat_flag_underflow = 0x10,
    softfloat_flag_inexact   = 0x20
};

inline const unsigned softfloat_all_exceptions_mask = 0x3f;

#define FLOATX80

#ifdef FLOATX80
#define RAISE_SW_C1 0x0200
#endif

/*----------------------------------------------------------------------------
| Software IEC/IEEE floating-point ordering relations
*----------------------------------------------------------------------------*/
enum {
    softfloat_relation_less      = -1,
    softfloat_relation_equal     =  0,
    softfloat_relation_greater   =  1,
    softfloat_relation_unordered =  2
};

/*----------------------------------------------------------------------------
| Software IEC/IEEE floating-point class.
*----------------------------------------------------------------------------*/
typedef enum {
    softfloat_zero,
    softfloat_SNaN,
    softfloat_QNaN,
    softfloat_negative_inf,
    softfloat_positive_inf,
    softfloat_denormal,
    softfloat_normalized
} softfloat_class_t;

/*----------------------------------------------------------------------------
| Options to indicate which negations to perform in f*_muladd()
| Using these differs from negating an input or output before calling
| the muladd function in that this means that a NaN doesn't have its
| sign bit inverted before it is propagated.
*----------------------------------------------------------------------------*/
enum {
    softfloat_mulAdd_subC           = 1,
    softfloat_muladd_negate_c       = softfloat_mulAdd_subC,
    softfloat_mulAdd_subProd        = 2,
    softfloat_muladd_negate_product = softfloat_mulAdd_subProd,
    softfloat_muladd_negate_result  = softfloat_muladd_negate_c | softfloat_muladd_negate_product
};

BX_CPP_INLINE void softfloat_setFlags(struct softfloat_status_t *status, int flags) {
    status->softfloat_exceptionFlags = flags;
}

/*----------------------------------------------------------------------------
| Routine to raise any or all of the software floating-point exception flags.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE void softfloat_raiseFlags(struct softfloat_status_t *status, int flags) {
    status->softfloat_exceptionFlags |= flags;
}

/*----------------------------------------------------------------------------
| Check if exception is masked.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE int softfloat_isMaskedException(const struct softfloat_status_t *status, int flags) {
    return status->softfloat_exceptionMasks & flags;
}

/*----------------------------------------------------------------------------
| Suppress generation of these exceptions.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE void softfloat_suppressException(struct softfloat_status_t *status, int flags) {
    status->softfloat_suppressException |= flags;
}

/*----------------------------------------------------------------------------
| Obtain current rounding mode.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint8_t softfloat_getRoundingMode(const struct softfloat_status_t *status) {
    return status->softfloat_roundingMode;
}

/*----------------------------------------------------------------------------
| Read denormals-are-zeroes flag.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE bool softfloat_denormalsAreZeros(const struct softfloat_status_t *status) {
    return status->softfloat_denormals_are_zeros;
}

/*----------------------------------------------------------------------------
| Read flush-underflow-to-zero flag.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE bool softfloat_flushUnderflowToZero(const struct softfloat_status_t *status) {
    return status->softfloat_flush_underflow_to_zero;
}

/*----------------------------------------------------------------------------
| Obtain current rounding precision for F80.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE uint8_t softfloat_extF80_roundingPrecision(const struct softfloat_status_t *status) {
    return status->extF80_roundingPrecision;
}

/*----------------------------------------------------------------------------
| Returns raised IEC/IEEE floating-point exception flags.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE int softfloat_getExceptionFlags(const struct softfloat_status_t *status) {
    return status->softfloat_exceptionFlags & ~status->softfloat_suppressException;
}

/*----------------------------------------------------------------------------
| Raise floating point precision lost up flag (floatx80 only).
*----------------------------------------------------------------------------*/
#ifdef FLOATX80
BX_CPP_INLINE void softfloat_setRoundingUp(struct softfloat_status_t *status) {
    status->softfloat_exceptionFlags |= RAISE_SW_C1;
}

/*----------------------------------------------------------------------------
| Drop a round-up indication a wider/earlier rounding stage left behind. Used
| when a later, narrower rounding step has real fractional bits of its own to
| decide with, making its own up/down decision authoritative.
*----------------------------------------------------------------------------*/
BX_CPP_INLINE void softfloat_clearRoundingUp(struct softfloat_status_t *status) {
    status->softfloat_exceptionFlags &= ~RAISE_SW_C1;
}
#endif

/*----------------------------------------------------------------------------
| Integer-to-floating-point conversion routines.
*----------------------------------------------------------------------------*/
float128_t extF80_to_f128(extFloat80_t, softfloat_status_t*);
float128_t i32_to_f128(int32_t);
bool extF80_isNaN(extFloat80_t);
bool extF80_isSignalingNaN(extFloat80_t);
bool f128_isSignalingNaN(float128_t);
extFloat80_t f128_to_extF80(float128_t, int32_t scale, uint8_t roundingMode, struct softfloat_status_t *);
float128_t f128_round(float128_t, uint8_t roundingPrecision, uint8_t roundingMode, struct softfloat_status_t *);
float128_t f128_add(float128_t, float128_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t f128_sub(float128_t, float128_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t f128_mul(float128_t, float128_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t f128_mul_by_extF80(float128_t, extFloat80_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
float128_t f128_mulAdd(float128_t, float128_t, float128_t, uint8_t op, struct softfloat_status_t *);
float128_t f128_div(float128_t, float128_t, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
bool f128_isSignalingNaN(float128_t);
bool f128_isNaN(float128_t);

BX_CPP_INLINE float128_t f128_add(float128_t a, float128_t b, struct softfloat_status_t *status) {
    return f128_add(a, b, softfloat_getRoundingMode(status), softfloat_extF80_roundingPrecision(status), status);
}
BX_CPP_INLINE float128_t f128_add(float128_t a, float128_t b, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_add(a, b, roundingMode, softfloat_extF80_roundingPrecision(status), status);
}
BX_CPP_INLINE float128_t f128_sub(float128_t a, float128_t b, struct softfloat_status_t *status) {
    return f128_sub(a, b, softfloat_getRoundingMode(status), softfloat_extF80_roundingPrecision(status), status);
}
BX_CPP_INLINE float128_t f128_sub(float128_t a, float128_t b, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_sub(a, b, roundingMode, softfloat_extF80_roundingPrecision(status), status);
}

BX_CPP_INLINE float128_t f128_mul(float128_t a, float128_t b, struct softfloat_status_t *status) {
    return f128_mul(a, b, softfloat_getRoundingMode(status), softfloat_extF80_roundingPrecision(status), status);
}
BX_CPP_INLINE float128_t f128_mul(float128_t a, float128_t b, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_mul(a, b, roundingMode, softfloat_extF80_roundingPrecision(status), status);
}

BX_CPP_INLINE float128_t f128_div(float128_t a, float128_t b, struct softfloat_status_t *status) {
    return f128_div(a, b, softfloat_getRoundingMode(status), softfloat_extF80_roundingPrecision(status), status);
}
BX_CPP_INLINE float128_t f128_div(float128_t a, float128_t b, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_div(a, b, roundingMode, softfloat_extF80_roundingPrecision(status), status);
}

BX_CPP_INLINE float128_t f128_mul_by_extF80(float128_t a, extFloat80_t b, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_mul_by_extF80(a, b, roundingMode, softfloat_extF80_roundingPrecision(status), status);
}

BX_CPP_INLINE extFloat80_t f128_to_extF80(float128_t a, struct softfloat_status_t *status) {
    return f128_to_extF80(a, 0, softfloat_getRoundingMode(status), status);
}
BX_CPP_INLINE extFloat80_t f128_to_extF80(float128_t a, uint8_t roundingMode, struct softfloat_status_t *status) {
    return f128_to_extF80(a, 0, roundingMode, status);
}

#endif

/*============================================================================

This C header file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016, 2018 The Regents of the
University of California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/

#ifndef specialize_h
#define specialize_h 1


/*----------------------------------------------------------------------------
| The values to return on conversions to 8-bit integer formats that raise an
| invalid exception.
*----------------------------------------------------------------------------*/
#define ui8_fromPosOverflow  0xFF
#define ui8_fromNegOverflow  0xFF
#define ui8_fromNaN          0xFF
#define i8_fromPosOverflow  (-0x7F - 1)
#define i8_fromNegOverflow  (-0x7F - 1)
#define i8_fromNaN          (-0x7F - 1)

#define ui8_minValue        (0)
#define ui8_maxValue        (0xFF)
#define i8_minNegativeValue (0x80)
#define i8_maxPositiveValue (0x7F)

/*----------------------------------------------------------------------------
| The values to return on conversions to 16-bit integer formats that raise an
| invalid exception.
*----------------------------------------------------------------------------*/
#define ui16_fromPosOverflow 0xFFFF
#define ui16_fromNegOverflow 0xFFFF
#define ui16_fromNaN         0xFFFF
#define i16_fromPosOverflow  (-0x7FFF - 1)
#define i16_fromNegOverflow  (-0x7FFF - 1)
#define i16_fromNaN          (-0x7FFF - 1)

#define ui16_minValue        (0)
#define ui16_maxValue        (0xFFFF)
#define i16_minNegativeValue (0x8000)
#define i16_maxPositiveValue (0x7FFF)

/*----------------------------------------------------------------------------
| The values to return on conversions to 32-bit integer formats that raise an
| invalid exception.
*----------------------------------------------------------------------------*/
#define ui32_fromPosOverflow 0xFFFFFFFF
#define ui32_fromNegOverflow 0xFFFFFFFF
#define ui32_fromNaN         0xFFFFFFFF
#define i32_fromPosOverflow  (-0x7FFFFFFF - 1)
#define i32_fromNegOverflow  (-0x7FFFFFFF - 1)
#define i32_fromNaN          (-0x7FFFFFFF - 1)

#define ui32_minValue        (0)
#define ui32_maxValue        (0xFFFFFFFF)
#define i32_minNegativeValue (0x80000000)
#define i32_maxPositiveValue (0x7FFFFFFF)

/*----------------------------------------------------------------------------
| The values to return on conversions to 64-bit integer formats that raise an
| invalid exception.
*----------------------------------------------------------------------------*/
#define ui64_fromPosOverflow UINT64_C(0xFFFFFFFFFFFFFFFF)
#define ui64_fromNegOverflow UINT64_C(0xFFFFFFFFFFFFFFFF)
#define ui64_fromNaN         UINT64_C(0xFFFFFFFFFFFFFFFF)
#define i64_fromPosOverflow  (-INT64_C(0x7FFFFFFFFFFFFFFF) - 1)
#define i64_fromNegOverflow  (-INT64_C(0x7FFFFFFFFFFFFFFF) - 1)
#define i64_fromNaN          (-INT64_C(0x7FFFFFFFFFFFFFFF) - 1)

#define ui64_minValue        UINT64_C(0)
#define ui64_maxValue        UINT64_C(0xFFFFFFFFFFFFFFFF)
#define i64_minNegativeValue UINT64_C(0x8000000000000000)
#define i64_maxPositiveValue UINT64_C(0x7FFFFFFFFFFFFFFF)

/*----------------------------------------------------------------------------
| "Common NaN" structure, used to transfer NaN representations from one format
| to another.
*----------------------------------------------------------------------------*/
struct commonNaN {
    bool sign;
#ifdef BX_LITTLE_ENDIAN
    uint64_t v0, v64;
#else
    uint64_t v64, v0;
#endif
};

/*----------------------------------------------------------------------------
| The bit pattern for a default generated 16-bit floating-point NaN.
*----------------------------------------------------------------------------*/
#define defaultNaNF16UI 0xFE00

/*----------------------------------------------------------------------------
| Returns true when 16-bit unsigned integer 'uiA' has the bit pattern of a
| 16-bit floating-point signaling NaN.
| Note:  This macro evaluates its argument more than once.
*----------------------------------------------------------------------------*/
#define softfloat_isSigNaNF16UI(uiA) ((((uiA) & 0x7E00) == 0x7C00) && ((uiA) & 0x01FF))

/*----------------------------------------------------------------------------
| Assuming 'uiA' has the bit pattern of a 16-bit floating-point NaN, converts
| this NaN to the common NaN form, and stores the resulting common NaN at the
| location pointed to by 'zPtr'.  If the NaN is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
void softfloat_f16UIToCommonNaN(uint16_t uiA, struct commonNaN *zPtr, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by 'aPtr' into a 16-bit floating-point
| NaN, and returns the bit pattern of this value as an unsigned integer.
*----------------------------------------------------------------------------*/
uint16_t softfloat_commonNaNToF16UI(const struct commonNaN *aPtr);

/*----------------------------------------------------------------------------
| Interpreting 'uiA' and 'uiB' as the bit patterns of two 16-bit floating-
| point values, at least one of which is a NaN, returns the bit pattern of
| the combined NaN result.  If either 'uiA' or 'uiB' has the pattern of a
| signaling NaN, the invalid exception is raised.
*----------------------------------------------------------------------------*/
uint16_t
 softfloat_propagateNaNF16UI(uint16_t uiA, uint16_t uiB, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| The bit pattern for a default generated 32-bit floating-point NaN.
*----------------------------------------------------------------------------*/
#define defaultNaNF32UI 0xFFC00000

/*----------------------------------------------------------------------------
| Returns true when 32-bit unsigned integer 'uiA' has the bit pattern of a
| 32-bit floating-point signaling NaN.
| Note:  This macro evaluates its argument more than once.
*----------------------------------------------------------------------------*/
#define softfloat_isSigNaNF32UI(uiA) ((((uiA) & 0x7FC00000) == 0x7F800000) && ((uiA) & 0x003FFFFF))

/*----------------------------------------------------------------------------
| Assuming 'uiA' has the bit pattern of a 32-bit floating-point NaN, converts
| this NaN to the common NaN form, and stores the resulting common NaN at the
| location pointed to by 'zPtr'.  If the NaN is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
void softfloat_f32UIToCommonNaN(uint32_t uiA, struct commonNaN *zPtr, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by 'aPtr' into a 32-bit floating-point
| NaN, and returns the bit pattern of this value as an unsigned integer.
*----------------------------------------------------------------------------*/
uint32_t softfloat_commonNaNToF32UI(const struct commonNaN *aPtr);

/*----------------------------------------------------------------------------
| Interpreting 'uiA' and 'uiB' as the bit patterns of two 32-bit floating-
| point values, at least one of which is a NaN, returns the bit pattern of
| the combined NaN result.  If either 'uiA' or 'uiB' has the pattern of a
| signaling NaN, the invalid exception is raised.
*----------------------------------------------------------------------------*/
uint32_t
 softfloat_propagateNaNF32UI(uint32_t uiA, uint32_t uiB, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| The bit pattern for a default generated 64-bit floating-point NaN.
*----------------------------------------------------------------------------*/
#define defaultNaNF64UI UINT64_C(0xFFF8000000000000)

/*----------------------------------------------------------------------------
| Returns true when 64-bit unsigned integer 'uiA' has the bit pattern of a
| 64-bit floating-point signaling NaN.
| Note:  This macro evaluates its argument more than once.
*----------------------------------------------------------------------------*/
#define softfloat_isSigNaNF64UI(uiA) ((((uiA) & UINT64_C(0x7FF8000000000000)) == UINT64_C(0x7FF0000000000000)) && ((uiA) & UINT64_C(0x0007FFFFFFFFFFFF)))

/*----------------------------------------------------------------------------
| Assuming 'uiA' has the bit pattern of a 64-bit floating-point NaN, converts
| this NaN to the common NaN form, and stores the resulting common NaN at the
| location pointed to by 'zPtr'.  If the NaN is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
void softfloat_f64UIToCommonNaN(uint64_t uiA, struct commonNaN *zPtr, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by 'aPtr' into a 64-bit floating-point
| NaN, and returns the bit pattern of this value as an unsigned integer.
*----------------------------------------------------------------------------*/
uint64_t softfloat_commonNaNToF64UI(const struct commonNaN *aPtr);

/*----------------------------------------------------------------------------
| Interpreting 'uiA' and 'uiB' as the bit patterns of two 64-bit floating-
| point values, at least one of which is a NaN, returns the bit pattern of
| the combined NaN result.  If either 'uiA' or 'uiB' has the pattern of a
| signaling NaN, the invalid exception is raised.
*----------------------------------------------------------------------------*/
uint64_t
 softfloat_propagateNaNF64UI(uint64_t uiA, uint64_t uiB, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| The bit pattern for a default generated 80-bit extended floating-point NaN.
*----------------------------------------------------------------------------*/
#define defaultNaNExtF80UI64 0xFFFF
#define defaultNaNExtF80UI0  UINT64_C(0xC000000000000000)

/*----------------------------------------------------------------------------
| Returns true when the 80-bit unsigned integer formed from concatenating
| 16-bit 'uiA64' and 64-bit 'uiA0' has the bit pattern of an 80-bit extended
| floating-point signaling NaN.
| Note:  This macro evaluates its arguments more than once.
*----------------------------------------------------------------------------*/
#define softfloat_isSigNaNExtF80UI(uiA64, uiA0) ((((uiA64) & 0x7FFF) == 0x7FFF) && ! ((uiA0) & UINT64_C(0x4000000000000000)) && ((uiA0) & UINT64_C(0x3FFFFFFFFFFFFFFF)))

/*----------------------------------------------------------------------------
| Assuming the unsigned integer formed from concatenating 'uiA64' and 'uiA0'
| has the bit pattern of an 80-bit extended floating-point NaN, converts
| this NaN to the common NaN form, and stores the resulting common NaN at the
| location pointed to by 'zPtr'.  If the NaN is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
void softfloat_extF80UIToCommonNaN(uint16_t uiA64, uint64_t uiA0, struct commonNaN *zPtr, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by 'aPtr' into an 80-bit extended
| floating-point NaN, and returns the bit pattern of this value as an unsigned
| integer.
*----------------------------------------------------------------------------*/
struct uint128 softfloat_commonNaNToExtF80UI(const struct commonNaN *aPtr);

/*----------------------------------------------------------------------------
| Interpreting the unsigned integer formed from concatenating 'uiA64' and
| 'uiA0' as an 80-bit extended floating-point value, and likewise interpreting
| the unsigned integer formed from concatenating 'uiB64' and 'uiB0' as another
| 80-bit extended floating-point value, and assuming at least on of these
| floating-point values is a NaN, returns the bit pattern of the combined NaN
| result.  If either original floating-point value is a signaling NaN, the
| invalid exception is raised.
*----------------------------------------------------------------------------*/
extFloat80_t
 softfloat_propagateNaNExtF80UI(
     uint16_t uiA64,
     uint64_t uiA0,
     uint16_t uiB64,
     uint64_t uiB0,
     struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| The bit pattern for a default generated 128-bit floating-point NaN.
*----------------------------------------------------------------------------*/
#define defaultNaNF128UI64 UINT64_C(0xFFFF800000000000)
#define defaultNaNF128UI0  UINT64_C(0)

/*----------------------------------------------------------------------------
| Returns true when the 128-bit unsigned integer formed from concatenating
| 64-bit 'uiA64' and 64-bit 'uiA0' has the bit pattern of a 128-bit floating-
| point signaling NaN.
| Note:  This macro evaluates its arguments more than once.
*----------------------------------------------------------------------------*/
#define softfloat_isSigNaNF128UI(uiA64, uiA0) ((((uiA64) & UINT64_C(0x7FFF800000000000)) == UINT64_C(0x7FFF000000000000)) && ((uiA0) || ((uiA64) & UINT64_C(0x00007FFFFFFFFFFF))))

/*----------------------------------------------------------------------------
| Assuming the unsigned integer formed from concatenating 'uiA64' and 'uiA0'
| has the bit pattern of a 128-bit floating-point NaN, converts this NaN to
| the common NaN form, and stores the resulting common NaN at the location
| pointed to by 'zPtr'.  If the NaN is a signaling NaN, the invalid exception
| is raised.
*----------------------------------------------------------------------------*/
void softfloat_f128UIToCommonNaN(uint64_t uiA64, uint64_t uiA0, struct commonNaN *zPtr, struct softfloat_status_t *status);

/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by 'aPtr' into a 128-bit floating-point
| NaN, and returns the bit pattern of this value as an unsigned integer.
*----------------------------------------------------------------------------*/
struct uint128 softfloat_commonNaNToF128UI(const struct commonNaN *);

/*----------------------------------------------------------------------------
| Interpreting the unsigned integer formed from concatenating 'uiA64' and
| 'uiA0' as a 128-bit floating-point value, and likewise interpreting the
| unsigned integer formed from concatenating 'uiB64' and 'uiB0' as another
| 128-bit floating-point value, and assuming at least on of these floating-
| point values is a NaN, returns the bit pattern of the combined NaN result.
| If either original floating-point value is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
struct uint128
 softfloat_propagateNaNF128UI(
     uint64_t uiA64,
     uint64_t uiA0,
     uint64_t uiB64,
     uint64_t uiB0,
     struct softfloat_status_t *status
);

#endif

/*============================================================================
This C source fragment is part of the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b.

Written by John R. Hauser.  This work was made possible in part by the
International Computer Science Institute, located at Suite 600, 1947 Center
Street, Berkeley, California 94704.  Funding was partially provided by the
National Science Foundation under grant MIP-9311980.  The original version
of this code was written as part of a project to build a fixed-point vector
processor in collaboration with the University of California at Berkeley,
overseen by Profs. Nelson Morgan and John Wawrzynek.  More information
is available through the Web page `http://www.cs.berkeley.edu/~jhauser/
arithmetic/SoftFloat.html'.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

#ifndef _SOFTFLOAT_SPECIALIZE_H_
#define _SOFTFLOAT_SPECIALIZE_H_


/*============================================================================
 * Adapted for Bochs (x86 achitecture simulator) by
 *            Stanislav Shwartsman [sshwarts at sourceforge net]
 * ==========================================================================*/

inline const Bit16s int16_indefinite = (Bit16s) 0x8000;
inline const Bit32s int32_indefinite = (Bit32s) 0x80000000;
inline const Bit64s int64_indefinite = (Bit64s) BX_CONST64(0x8000000000000000);

inline const Bit16u uint16_indefinite = 0xffff;
inline const Bit32u uint32_indefinite = 0xffffffff;
inline const Bit64u uint64_indefinite = BX_CONST64(0xffffffffffffffff);

/*----------------------------------------------------------------------------
| Commonly used half-precision floating point constants
*----------------------------------------------------------------------------*/
inline const float16 float16_negative_inf  = 0xfc00;
inline const float16 float16_positive_inf  = 0x7c00;
inline const float16 float16_negative_zero = 0x8000;
inline const float16 float16_positive_zero = 0x0000;

/*----------------------------------------------------------------------------
| The pattern for a default generated half-precision NaN.
*----------------------------------------------------------------------------*/
inline const float16 float16_default_nan = 0xFE00;

#define FLOAT16_EXP_BIAS 0xF

/*----------------------------------------------------------------------------
| Packs the sign `zSign', exponent `zExp', and significand `zSig' into a
| single-precision floating-point value, returning the result.  After being
| shifted into the proper positions, the three fields are simply added
| together to form the result.  This means that any integer portion of `zSig'
| will be added into the exponent.  Since a properly normalized significand
| will have an integer portion equal to 1, the `zExp' input should be 1 less
| than the desired result exponent whenever `zSig' is a complete, normalized
| significand.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE float16 packFloat16(int zSign, int zExp, Bit16u zSig)
{
    return (((Bit16u) zSign)<<15) + (((Bit16u) zExp)<<10) + zSig;
}

/*----------------------------------------------------------------------------
| Commonly used single-precision floating point constants
*----------------------------------------------------------------------------*/
inline const float32 float32_negative_inf  = 0xff800000;
inline const float32 float32_positive_inf  = 0x7f800000;
inline const float32 float32_negative_zero = 0x80000000;
inline const float32 float32_positive_zero = 0x00000000;
inline const float32 float32_negative_one  = 0xbf800000;
inline const float32 float32_positive_one  = 0x3f800000;
inline const float32 float32_max_float     = 0x7f7fffff;
inline const float32 float32_min_float     = 0xff7fffff;

/*----------------------------------------------------------------------------
| The pattern for a default generated single-precision NaN.
*----------------------------------------------------------------------------*/
inline const float32 float32_default_nan   = 0xffc00000;

#define FLOAT32_EXP_BIAS 0x7F

/*----------------------------------------------------------------------------
| Packs the sign `zSign', exponent `zExp', and significand `zSig' into a
| single-precision floating-point value, returning the result.  After being
| shifted into the proper positions, the three fields are simply added
| together to form the result.  This means that any integer portion of `zSig'
| will be added into the exponent.  Since a properly normalized significand
| will have an integer portion equal to 1, the `zExp' input should be 1 less
| than the desired result exponent whenever `zSig' is a complete, normalized
| significand.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE float32 packFloat32(int zSign, Bit16s zExp, Bit32u zSig)
{
    return (((Bit32u) zSign)<<31) + (((Bit32u) zExp)<<23) + zSig;
}

/*----------------------------------------------------------------------------
| Commonly used single-precision floating point constants
*----------------------------------------------------------------------------*/
inline const float64 float64_negative_inf  = BX_CONST64(0xfff0000000000000);
inline const float64 float64_positive_inf  = BX_CONST64(0x7ff0000000000000);
inline const float64 float64_negative_zero = BX_CONST64(0x8000000000000000);
inline const float64 float64_positive_zero = BX_CONST64(0x0000000000000000);
inline const float64 float64_negative_one  = BX_CONST64(0xbff0000000000000);
inline const float64 float64_positive_one  = BX_CONST64(0x3ff0000000000000);
inline const float64 float64_max_float     = BX_CONST64(0x7fefffffffffffff);
inline const float64 float64_min_float     = BX_CONST64(0xffefffffffffffff);

/*----------------------------------------------------------------------------
| The pattern for a default generated double-precision NaN.
*----------------------------------------------------------------------------*/
inline const float64 float64_default_nan = BX_CONST64(0xFFF8000000000000);

#define FLOAT64_EXP_BIAS 0x3FF

/*----------------------------------------------------------------------------
| Packs the sign `zSign', exponent `zExp', and significand `zSig' into a
| double-precision floating-point value, returning the result.  After being
| shifted into the proper positions, the three fields are simply added
| together to form the result.  This means that any integer portion of `zSig'
| will be added into the exponent.  Since a properly normalized significand
| will have an integer portion equal to 1, the `zExp' input should be 1 less
| than the desired result exponent whenever `zSig' is a complete, normalized
| significand.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE float64 packFloat64(int zSign, Bit16s zExp, Bit64u zSig)
{
    return (((Bit64u) zSign)<<63) + (((Bit64u) zExp)<<52) + zSig;
}

/*----------------------------------------------------------------------------
| The pattern for a default generated extended double-precision NaN.  The
| `high' and `low' values hold the most- and least-significant bits,
| respectively.
*----------------------------------------------------------------------------*/
#define floatx80_default_nan_exp 0xFFFF
#define floatx80_default_nan_fraction BX_CONST64(0xC000000000000000)

#define FLOATX80_EXP_BIAS 0x3FFF

/*----------------------------------------------------------------------------
| Packs the sign `zSign', exponent `zExp', and significand `zSig' into an
| extended double-precision floating-point value, returning the result.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE floatx80 packFloatx80(int zSign, Bit32s zExp, Bit64u zSig)
{
    floatx80 z;
    z.signif = zSig;
    z.signExp = (zSign << 15) + zExp;
    return z;
}

/*----------------------------------------------------------------------------
| The pattern for a default generated extended double-precision NaN.
*----------------------------------------------------------------------------*/
inline const floatx80 floatx80_default_nan =
    packFloatx80(0, floatx80_default_nan_exp, floatx80_default_nan_fraction);

#ifdef FLOAT128

/*----------------------------------------------------------------------------
| Packs the sign `zSign', the exponent `zExp', and the significand formed
| by the concatenation of `zSig0' and `zSig1' into a quadruple-precision
| floating-point value, returning the result.  After being shifted into the
| proper positions, the three fields `zSign', `zExp', and `zSig0' are simply
| added together to form the most significant 32 bits of the result.  This
| means that any integer portion of `zSig0' will be added into the exponent.
| Since a properly normalized significand will have an integer portion equal
| to 1, the `zExp' input should be 1 less than the desired result exponent
| whenever `zSig0' and `zSig1' concatenated form a complete, normalized
| significand.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE float128_t packFloat128(int zSign, Bit32s zExp, Bit64u zSig0, Bit64u zSig1)
{
    float128_t z;
    z.v0  = zSig1;
    z.v64 = (((Bit64u) zSign)<<63) + (((Bit64u) zExp)<<48) + zSig0;
    return z;
}

/*----------------------------------------------------------------------------
| Packs two 64-bit precision integers into into the quadruple-precision
| floating-point value, returning the result.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE float128_t packFloat128(Bit64u zHi, Bit64u zLo)
{
    float128_t z;
    z.v0  = zLo;
    z.v64 = zHi;
    return z;
}

#ifdef _MSC_VER
#define PACK_FLOAT_128(hi,lo) { lo, hi }
#else
#define PACK_FLOAT_128(hi,lo) packFloat128(BX_CONST64(hi),BX_CONST64(lo))
#endif

#endif /* FLOAT128 */

#endif

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b, written for Bochs (x86 achitecture simulator)
floating point emulation.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

#ifndef _FPU_CONSTANTS_H_
#define _FPU_CONSTANTS_H_


// Pentium CPU uses only 68-bit precision M_PI approximation
// #define BETTER_THAN_PENTIUM

/*============================================================================
 * Written for Bochs (x86 achitecture simulator) by
 *            Stanislav Shwartsman [sshwarts at sourceforge net]
 * ==========================================================================*/

//////////////////////////////
// PI, PI/2, PI/4 constants
//////////////////////////////

#define FLOATX80_PI_EXP  (0x4000)

// 128-bit PI fraction
#ifdef BETTER_THAN_PENTIUM
#define FLOAT_PI_HI (BX_CONST64(0xc90fdaa22168c234))
#define FLOAT_PI_LO (BX_CONST64(0xc4c6628b80dc1cd1))
#else
#define FLOAT_PI_HI (BX_CONST64(0xc90fdaa22168c234))
#define FLOAT_PI_LO (BX_CONST64(0xC000000000000000))
#endif

#define FLOATX80_PI2_EXP  (0x3FFF)
#define FLOATX80_PI4_EXP  (0x3FFE)

#endif

/* Table-driven arc-tangent constants for FPATAN (float128_t encoding).  Generated - do not edit by hand. */
#ifndef BX_FPATAN_CONSTANTS_H
#define BX_FPATAN_CONSTANTS_H

#define FPATAN_PI_HI BX_CONST64(0x4000921FB54442D1)
#define FPATAN_PI_LO BX_CONST64(0x8469800000000000)
#define FPATAN_PIBY2_HI BX_CONST64(0x3FFF921FB54442D1)
#define FPATAN_PIBY2_LO BX_CONST64(0x8469800000000000)
#define FPATAN_A1_HI BX_CONST64(0xBFFD555555555555)
#define FPATAN_A1_LO BX_CONST64(0x4D7C000000000000)
#define FPATAN_A2_HI BX_CONST64(0x3FFC999999999082)
#define FPATAN_A2_LO BX_CONST64(0x2C05800000000000)
#define FPATAN_A3_HI BX_CONST64(0xBFFC2492478194EB)
#define FPATAN_A3_LO BX_CONST64(0x0DEE000000000000)
#define FPATAN_A4_HI BX_CONST64(0x3FFBC6E0FD04CE22)
#define FPATAN_A4_LO BX_CONST64(0x6CBC000000000000)
#define FPATAN_B1_HI BX_CONST64(0xBFFD555555555555)
#define FPATAN_B1_LO BX_CONST64(0x5550C00000000000)
#define FPATAN_B2_HI BX_CONST64(0x3FFC999999999998)
#define FPATAN_B2_LO BX_CONST64(0x5ADCC00000000000)
#define FPATAN_B3_HI BX_CONST64(0xBFFC2492492483F2)
#define FPATAN_B3_LO BX_CONST64(0x9124C00000000000)
#define FPATAN_B4_HI BX_CONST64(0x3FFBC71C712F9BD9)
#define FPATAN_B4_LO BX_CONST64(0x8B24400000000000)
#define FPATAN_B5_HI BX_CONST64(0xBFFB745B82F782C4)
#define FPATAN_B5_LO BX_CONST64(0xBBBA000000000000)
#define FPATAN_B6_HI BX_CONST64(0x3FFB3900EF8F8F1C)
#define FPATAN_B6_LO BX_CONST64(0x96A8000000000000)

inline const Bit64u fpatan_atan_hi[33] = {
    BX_CONST64(0x0000000000000000), BX_CONST64(0x3FF9FFD55BBA9762), BX_CONST64(0x3FFAFF55BB72CFDE),
    BX_CONST64(0x3FFB7EE182602F10), BX_CONST64(0x3FFBFD5BA9AAC2F6), BX_CONST64(0x3FFC3D6EEE8C6626),
    BX_CONST64(0x3FFC7B97B4BCE5B0), BX_CONST64(0x3FFCB90D7529260A), BX_CONST64(0x3FFCF5B75F92C80D),
    BX_CONST64(0x3FFD18BF5A30BF17), BX_CONST64(0x3FFD362773707EBC), BX_CONST64(0x3FFD530AD9951CD4),
    BX_CONST64(0x3FFD6F61941E4DEF), BX_CONST64(0x3FFD8B24D394A1B2), BX_CONST64(0x3FFDA64EEC3CC23F),
    BX_CONST64(0x3FFDC0DB4C94EC9E), BX_CONST64(0x3FFDDAC670561BB4), BX_CONST64(0x3FFDF40DD0B54141),
    BX_CONST64(0x3FFE0657E94DB30C), BX_CONST64(0x3FFE1255D9BFBD2A), BX_CONST64(0x3FFE1E00BABDEFEB),
    BX_CONST64(0x3FFE2958E59308E3), BX_CONST64(0x3FFE345F01CCE37B), BX_CONST64(0x3FFE3F13FB89E96F),
    BX_CONST64(0x3FFE4978FA3269EE), BX_CONST64(0x3FFE538F57B89061), BX_CONST64(0x3FFE5D58987169B1),
    BX_CONST64(0x3FFE66D663923E08), BX_CONST64(0x3FFE700A7C578463), BX_CONST64(0x3FFE78F6BBD5D315),
    BX_CONST64(0x3FFE819D0B7158A4), BX_CONST64(0x3FFE89FF5FF57F1F), BX_CONST64(0x3FFE921FB54442D1),
};
inline const Bit64u fpatan_atan_lo[33] = {
    BX_CONST64(0x0000000000000000), BX_CONST64(0x4A85000000000000), BX_CONST64(0x9C6D800000000000),
    BX_CONST64(0xE8C1400000000000), BX_CONST64(0xDC65800000000000), BX_CONST64(0xC586800000000000),
    BX_CONST64(0x2269000000000000), BX_CONST64(0x2046000000000000), BX_CONST64(0xD62AC00000000000),
    BX_CONST64(0x8261800000000000), BX_CONST64(0xBCD3800000000000), BX_CONST64(0x9DB5400000000000),
    BX_CONST64(0x08E7000000000000), BX_CONST64(0x56DB400000000000), BX_CONST64(0xCB6C800000000000),
    BX_CONST64(0xF8CF800000000000), BX_CONST64(0xF68AC00000000000), BX_CONST64(0x7CB8C00000000000),
    BX_CONST64(0xFC54800000000000), BX_CONST64(0x8F6A000000000000), BX_CONST64(0x3F36C00000000000),
    BX_CONST64(0x0DEC400000000000), BX_CONST64(0xB440800000000000), BX_CONST64(0x43DA000000000000),
    BX_CONST64(0x1248400000000000), BX_CONST64(0xEB91400000000000), BX_CONST64(0x8100400000000000),
    BX_CONST64(0x6D22C00000000000), BX_CONST64(0x3CE7800000000000), BX_CONST64(0xE501C00000000000),
    BX_CONST64(0xCC81000000000000), BX_CONST64(0x7AA9000000000000), BX_CONST64(0x8469800000000000),
};

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


// the table is used only by countLeadingZeros16/32/64 when not implemented using __builtin_clz
#ifndef SOFTFLOAT_BUILTIN_CLZ

inline const uint_least8_t softfloat_countLeadingZeros8[256] = {
    8, 7, 6, 6, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4, 4,
    3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
    2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
};

#endif


/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


#ifndef softfloat_countLeadingZeros64

#define softfloat_countLeadingZeros64 softfloat_countLeadingZeros64

inline uint8_t softfloat_countLeadingZeros64(uint64_t a)
{
    uint8_t count;
    uint32_t a32;

    count = 0;
    a32 = a>>32;
    if (! a32) {
        count = 32;
        a32 = a;
    }
    /*------------------------------------------------------------------------
    | From here, result is current count + count leading zeros of `a32'.
    *------------------------------------------------------------------------*/
    if (a32 < 0x10000) {
        count += 16;
        a32 <<= 16;
    }
    if (a32 < 0x1000000) {
        count += 8;
        a32 <<= 8;
    }
    count += softfloat_countLeadingZeros8[a32>>24];
    return count;
}

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


#ifndef softfloat_mul64To128

inline struct uint128 softfloat_mul64To128(uint64_t a, uint64_t b)
{
    uint32_t a32, a0, b32, b0;
    struct uint128 z;
    uint64_t mid1, mid;

    a32 = a>>32;
    a0 = a;
    b32 = b>>32;
    b0 = b;
    z.v0 = (uint64_t) a0 * b0;
    mid1 = (uint64_t) a32 * b0;
    mid = mid1 + (uint64_t) a0 * b32;
    z.v64 = (uint64_t) a32 * b32;
    z.v64 += (uint64_t) (mid < mid1)<<32 | mid>>32;
    mid <<= 32;
    z.v0 += mid;
    z.v64 += (z.v0 < mid);
    return z;
}

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


#ifndef softfloat_mul128To256M

#define softfloat_mul128To256M softfloat_mul128To256M

inline void
 softfloat_mul128To256M(uint64_t a64, uint64_t a0, uint64_t b64, uint64_t b0, uint64_t *zPtr)
{
    struct uint128 p0, p64, p128;
    uint64_t z64, z128, z192;

    p0 = softfloat_mul64To128(a0, b0);
    zPtr[indexWord(4, 0)] = p0.v0;
    p64 = softfloat_mul64To128(a64, b0);
    z64 = p64.v0 + p0.v64;
    z128 = p64.v64 + (z64 < p64.v0);
    p128 = softfloat_mul64To128(a64, b64);
    z128 += p128.v0;
    z192 = p128.v64 + (z128 < p128.v0);
    p64 = softfloat_mul64To128(a0, b64);
    z64 += p64.v0;
    zPtr[indexWord(4, 1)] = z64;
    p64.v64 += (z64 < p64.v0);
    z128 += p64.v64;
    zPtr[indexWord(4, 2)] = z128;
    zPtr[indexWord(4, 3)] = z192 + (z128 < p64.v64);
}

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


#ifndef softfloat_shiftRightJam128

inline struct uint128
 softfloat_shiftRightJam128(uint64_t a64, uint64_t a0, uint32_t dist)
{
    uint8_t u8NegDist;
    struct uint128 z;

    if (dist < 64) {
        u8NegDist = -dist;
        z.v64 = a64>>dist;
        z.v0 =
            a64<<(u8NegDist & 63) | a0>>dist
                | ((uint64_t) (a0<<(u8NegDist & 63)) != 0);
    } else {
        z.v64 = 0;
        z.v0 =
            (dist < 127)
                ? a64>>(dist & 63)
                      | (((a64 & (((uint64_t) 1<<(dist & 63)) - 1)) | a0)
                             != 0)
                : ((a64 | a0) != 0);
    }
    return z;
}

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


#ifndef softfloat_shiftRightJam128Extra

inline struct uint128_extra
 softfloat_shiftRightJam128Extra(uint64_t a64, uint64_t a0, uint64_t extra, uint32_t dist)
{
    uint8_t u8NegDist;
    struct uint128_extra z;

    u8NegDist = -dist;
    if (dist < 64) {
        z.v.v64 = a64>>dist;
        z.v.v0 = a64<<(u8NegDist & 63) | a0>>dist;
        z.extra = a0<<(u8NegDist & 63);
    } else {
        z.v.v64 = 0;
        if (dist == 64) {
            z.v.v0 = a64;
            z.extra = a0;
        } else {
            extra |= a0;
            if (dist < 128) {
                z.v.v0 = a64>>(dist & 63);
                z.extra = a64<<(u8NegDist & 63);
            } else {
                z.v.v0 = 0;
                z.extra = (dist == 128) ? a64 : (a64 != 0);
            }
        }
    }
    z.extra |= (extra != 0);
    return z;

}

#endif

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline struct exp32_sig128 softfloat_normSubnormalF128Sig(uint64_t sig64, uint64_t sig0)
{
    int8_t shiftDist;
    struct exp32_sig128 z;

    if (! sig64) {
        shiftDist = softfloat_countLeadingZeros64(sig0) - 15;
        z.exp = -63 - shiftDist;
        if (shiftDist < 0) {
            z.sig.v64 = sig0>>-shiftDist;
            z.sig.v0  = sig0<<(shiftDist & 63);
        } else {
            z.sig.v64 = sig0<<shiftDist;
            z.sig.v0  = 0;
        }
    } else {
        shiftDist = softfloat_countLeadingZeros64(sig64) - 15;
        z.exp = 1 - shiftDist;
        z.sig = softfloat_shortShiftLeft128(sig64, sig0, shiftDist);
    }
    return z;
}


/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline struct exp32_sig64 softfloat_normSubnormalExtF80Sig(uint64_t sig)
{
    int8_t shiftDist;
    struct exp32_sig64 z;

    shiftDist = softfloat_countLeadingZeros64(sig);
    z.exp = -shiftDist;
    z.sig = sig<<shiftDist;
    return z;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2017 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline extFloat80_t packToExtF80(uint16_t signExp, uint64_t sig)
{
    extFloat80_t z;
    z.signExp = signExp;
    z.signif  = sig;
    return z;
}

inline extFloat80_t packToExtF80(bool sign, uint16_t exp, uint64_t sig)
{
    extFloat80_t z;
    z.signExp = packToExtF80UI64(sign, exp);
    z.signif = sig;
    return z;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2017 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline extFloat80_t softfloat_roundPackToExtF80(bool sign, int32_t exp, uint64_t sig, uint64_t sigExtra, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    return softfloat_roundPackToExtF80(sign, exp, sig, sigExtra, roundingPrecision, softfloat_getRoundingMode(status), status);
}

inline extFloat80_t softfloat_roundPackToExtF80(bool sign, int32_t exp, uint64_t sig, uint64_t sigExtra, uint8_t roundingPrecision, uint8_t roundingMode, struct softfloat_status_t *status)
{
    bool roundNearEven;
    uint64_t roundIncrement, roundMask, roundBits;
    bool isTiny, doIncrement;
    struct uint64_extra sig64Extra;
    uint64_t sigExact;

    /*------------------------------------------------------------------------
    | 'roundingMode' is passed explicitly (rather than read from 'status') so
    | callers can round an intermediate step in a mode other than the one
    | currently programmed. Exception flags are still reported via 'status'.
    *------------------------------------------------------------------------*/
    roundNearEven = (roundingMode == softfloat_round_near_even);
    if (roundingPrecision == 80) goto precision80;
    if (roundingPrecision == 64) {
        roundIncrement = UINT64_C(0x0000000000000400);
        roundMask = UINT64_C(0x00000000000007FF);
    } else if (roundingPrecision == 32) {
        roundIncrement = UINT64_C(0x0000008000000000);
        roundMask = UINT64_C(0x000000FFFFFFFFFF);
    } else {
        goto precision80;
    }
    sig |= (sigExtra != 0);
    if (! roundNearEven && (roundingMode != softfloat_round_near_maxMag)) {
        roundIncrement =
            (roundingMode == (sign ? softfloat_round_min : softfloat_round_max)) ? roundMask : 0;
    }
    roundBits = sig & roundMask;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (0x7FFD <= (uint32_t) (exp - 1)) {
        if (exp <= 0) {
            /*----------------------------------------------------------------
            *----------------------------------------------------------------*/
            isTiny = (exp < 0) || (sig <= (uint64_t) (sig + roundIncrement));
            if (isTiny && sig && ! softfloat_isMaskedException(status, softfloat_flag_underflow)) {
                softfloat_raiseFlags(status, softfloat_flag_underflow);
                exp += 0x6000;
                if (exp <= 0) {
                    /* still not representable even after the wrap - unrescuable
                       underflow, deliver a true (signed) zero */
                    softfloat_raiseFlags(status, softfloat_flag_inexact);
                    return packToExtF80(sign, 0, 0);
                }
            }
            else {
                sig = softfloat_shiftRightJam64(sig, 1 - exp);
                roundBits = sig & roundMask;
                sigExact = sig;
                sig += roundIncrement;
                exp = ((sig & UINT64_C(0x8000000000000000)) != 0);
                roundIncrement = roundMask + 1;
                if (roundNearEven && (roundBits<<1 == roundIncrement)) {
                    roundMask |= roundIncrement;
                }
                sig &= ~roundMask;
                if (roundBits) {
                    softfloat_raiseFlags(status, softfloat_flag_inexact);
                    /* real fractional bits at this step - its own decision is
                       authoritative, drop any stale hint from an earlier stage */
                    softfloat_clearRoundingUp(status);
                    if (sig > sigExact) softfloat_setRoundingUp(status);
                    if (isTiny)
                        softfloat_raiseFlags(status, softfloat_flag_underflow);
                }
                return packToExtF80(sign, exp, sig);
            }
        }
        if ((0x7FFE < exp) || ((exp == 0x7FFE) && ((uint64_t) (sig + roundIncrement) < sig))) {
            if (! softfloat_isMaskedException(status, softfloat_flag_overflow)) {
                softfloat_raiseFlags(status, softfloat_flag_overflow);
                exp -= 0x6000;
            }
            if ((0x7FFE < exp) || ((exp == 0x7FFE) && ((uint64_t) (sig + roundIncrement) < sig))) {
                goto overflow;
            }
        }
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    sigExact = sig;
    sig = (uint64_t) (sig + roundIncrement);
    if (sig < roundIncrement) {
        ++exp;
        sig = UINT64_C(0x8000000000000000);
        sigExact >>= 1; // must scale also, or else later tests will fail
    }
    roundIncrement = roundMask + 1;
    if (roundNearEven && (roundBits<<1 == roundIncrement)) {
        roundMask |= roundIncrement;
    }
    sig &= ~roundMask;
    if (roundBits) {
        softfloat_raiseFlags(status, softfloat_flag_inexact);
        /* real fractional bits at this step - its own decision is
           authoritative, drop any stale hint from an earlier stage */
        softfloat_clearRoundingUp(status);
        if (sig > sigExact) softfloat_setRoundingUp(status);
    }
    return packToExtF80(sign, exp, sig);
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 precision80:
    doIncrement = (UINT64_C(0x8000000000000000) <= sigExtra);
    if (! roundNearEven && (roundingMode != softfloat_round_near_maxMag)) {
        doIncrement =
            (roundingMode == (sign ? softfloat_round_min : softfloat_round_max)) && sigExtra;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (0x7FFD <= (uint32_t) (exp - 1)) {
        if (exp <= 0) {
            /*----------------------------------------------------------------
            *----------------------------------------------------------------*/
            isTiny = (exp < 0) || ! doIncrement || (sig < UINT64_C(0xFFFFFFFFFFFFFFFF));
            if (isTiny && sig && ! softfloat_isMaskedException(status, softfloat_flag_underflow)) {
                softfloat_raiseFlags(status, softfloat_flag_underflow);
                exp += 0x6000;
                if (exp <= 0) {
                    /* still not representable even after the wrap - unrescuable
                       underflow, deliver a true (signed) zero */
                    softfloat_raiseFlags(status, softfloat_flag_inexact);
                    return packToExtF80(sign, 0, 0);
                }
            }
            else {
                sig64Extra = softfloat_shiftRightJam64Extra(sig, sigExtra, 1 - exp);
                exp = 0;
                sig = sig64Extra.v;
                sigExtra = sig64Extra.extra;
                if (sigExtra) {
                    softfloat_raiseFlags(status, softfloat_flag_inexact);
                    if (isTiny)
                        softfloat_raiseFlags(status, softfloat_flag_underflow);
                    /* this narrowing step has real fractional bits to decide
                       with, so ITS own up/down decision below is authoritative -
                       drop any round-up hint an earlier (wider) rounding stage
                       left behind, it no longer applies */
                    softfloat_clearRoundingUp(status);
                }
                doIncrement = (UINT64_C(0x8000000000000000) <= sigExtra);
                if (! roundNearEven && (roundingMode != softfloat_round_near_maxMag)) {
                    doIncrement =
                        (roundingMode == (sign ? softfloat_round_min : softfloat_round_max)) && sigExtra;
                }
                if (doIncrement) {
                    sigExact = sig;
                    ++sig;
                    sig &= ~(uint64_t) (! (sigExtra & UINT64_C(0x7FFFFFFFFFFFFFFF)) & roundNearEven);
                    exp = ((sig & UINT64_C(0x8000000000000000)) != 0);
                    if (sig > sigExact)
                        softfloat_setRoundingUp(status);
                }
                return packToExtF80(sign, exp, sig);
            }
        }
        if ((0x7FFE < exp) || ((exp == 0x7FFE) && (sig == UINT64_C(0xFFFFFFFFFFFFFFFF)) && doIncrement)) {
            if (! softfloat_isMaskedException(status, softfloat_flag_overflow)) {
                softfloat_raiseFlags(status, softfloat_flag_overflow);
                exp -= 0x6000;
            }
            if ((0x7FFE < exp) || ((exp == 0x7FFE) && (sig == UINT64_C(0xFFFFFFFFFFFFFFFF)) && doIncrement)) {
                /*----------------------------------------------------------------
                *----------------------------------------------------------------*/
                roundMask = 0;
 overflow:
                softfloat_raiseFlags(status, softfloat_flag_overflow | softfloat_flag_inexact);
                if (! softfloat_isMaskedException(status, softfloat_flag_overflow)) {
                    /* got here via the unmasked-overflow wrap and the true
                       (unbounded) exponent still doesn't fit - genuinely
                       unrepresentable even wrapped, deliver infinity
                       unconditionally, independent of the rounding mode */
                    exp = 0x7FFF;
                    sig = UINT64_C(0x8000000000000000);
                    softfloat_setRoundingUp(status);
                } else if (roundNearEven
                    || (roundingMode == softfloat_round_near_maxMag)
                    || (roundingMode == (sign ? softfloat_round_min : softfloat_round_max))
                ) {
                    exp = 0x7FFF;
                    sig = UINT64_C(0x8000000000000000);
                    softfloat_setRoundingUp(status);
                } else {
                    exp = 0x7FFE;
                    sig = ~roundMask;
                }
                return packToExtF80(sign, exp, sig);
            }
        }
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (sigExtra) {
        softfloat_raiseFlags(status, softfloat_flag_inexact);
        /* this narrowing step has real fractional bits to decide with, so ITS
           own up/down decision below is authoritative - drop any round-up hint
           an earlier (wider) rounding stage left behind, it no longer applies */
        softfloat_clearRoundingUp(status);
    }
    if (doIncrement) {
        sigExact = sig;
        ++sig;
        if (! sig) {
            ++exp;
            sig = UINT64_C(0x8000000000000000);
            sigExact >>= 1;  // must scale also, or else later tests will fail
        } else {
            sig &= ~(uint64_t) (! (sigExtra & UINT64_C(0x7FFFFFFFFFFFFFFF)) & roundNearEven);
        }
        if (sig > sigExact)
            softfloat_setRoundingUp(status);
    }
    else {
        if (! sig) exp = 0;
    }
    return packToExtF80(sign, exp, sig);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline extFloat80_t
 softfloat_normRoundPackToExtF80(
     bool sign,
     int32_t exp,
     uint64_t sig,
     uint64_t sigExtra,
     uint8_t roundingPrecision,
     struct softfloat_status_t *status)
{
    int8_t shiftDist;
    struct uint128 sig128;

    if (! sig) {
        exp -= 64;
        sig = sigExtra;
        sigExtra = 0;
    }
    shiftDist = softfloat_countLeadingZeros64(sig);
    exp -= shiftDist;
    if (shiftDist) {
        sig128 = softfloat_shortShiftLeft128(sig, sigExtra, shiftDist);
        sig = sig128.v64;
        sigExtra = sig128.v0;
    }
    return
        softfloat_roundPackToExtF80(sign, exp, sig, sigExtra, roundingPrecision, status);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2017 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t
 softfloat_roundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, uint64_t sigExtra, struct softfloat_status_t *status)
{
    return softfloat_roundPackToF128(sign, exp, sig64, sig0, sigExtra, softfloat_getRoundingMode(status), status->extF80_roundingPrecision, status);
}

inline float128_t
 softfloat_roundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, uint64_t sigExtra, uint8_t roundingMode, struct softfloat_status_t *status)
{
    return softfloat_roundPackToF128(sign, exp, sig64, sig0, sigExtra, roundingMode, status->extF80_roundingPrecision, status);
}

inline float128_t
 softfloat_roundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, uint64_t sigExtra, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    bool roundNearEven, doIncrement, isTiny;
    struct uint128_extra sig128Extra;
    struct uint128 sig128;
    float128_t z;

    /*------------------------------------------------------------------------
    | 'roundingMode' and 'roundingPrecision' are passed explicitly (rather than
    | read from 'status') so callers can round an intermediate step in a mode /
    | to a width other than the one currently programmed.  Exception flags are
    | still reported via 'status'.
    *------------------------------------------------------------------------*/
    roundNearEven = (roundingMode == softfloat_round_near_even);

    /*------------------------------------------------------------------------
    | Optional narrow-precision clamp: when 'roundingPrecision' is in 83..127
    | the float128_t result is reduced to a (precision - 16) bit significand
    | (83 => 67 bits), emulating the internal extended-precision format of the
    | P5/P6 x87 real microcode.
    *------------------------------------------------------------------------*/
    if (83 <= roundingPrecision && roundingPrecision <= 127) {
        unsigned drop = 113 - (roundingPrecision - 16); // 2..46, within sig0
        uint64_t ulp = UINT64_C(1) << drop;
        uint64_t rem = sig0 & (ulp - 1);
        uint64_t sticky = rem | (sigExtra != 0);
        bool inc;
        switch (roundingMode) {
          default: /* softfloat_round_minMag - truncate, as the real microcode does */
            inc = 0;
            break;
          case softfloat_round_near_even:
            inc = (rem > (ulp>>1)) || ((rem == (ulp>>1)) && (sig0 & ulp));
            break;
          case softfloat_round_near_maxMag:
            inc = (rem >= (ulp>>1));
            break;
          case softfloat_round_min:
            inc = sign && sticky;
            break;
          case softfloat_round_max:
            inc = ! sign && sticky;
            break;
          case softfloat_round_odd:
            inc = sticky && ! (sig0 & ulp);
            break;
        }
        sig0 &= ~(ulp - 1);
        sigExtra = 0;
        if (sticky)
            softfloat_raiseFlags(status, softfloat_flag_inexact);
        if (inc) {
            sig128 = softfloat_add128(sig64, sig0, 0, ulp);
            sig64 = sig128.v64;
            sig0  = sig128.v0;
            if (UINT64_C(0x0002000000000000) <= sig64) {
                sig128Extra = softfloat_shortShiftRightJam128Extra(sig64, sig0, 0, 1);
                sig64 = sig128Extra.v.v64;
                sig0  = sig128Extra.v.v0;
                exp++;
            }
        }
    }

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    doIncrement = (UINT64_C(0x8000000000000000) <= sigExtra);
    if (! roundNearEven && (roundingMode != softfloat_round_near_maxMag)) {
        doIncrement =
            (roundingMode == (sign ? softfloat_round_min : softfloat_round_max))
                && sigExtra;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (0x7FFD <= (uint32_t) exp) {
        if (exp < 0) {
            /*----------------------------------------------------------------
            *----------------------------------------------------------------*/
            isTiny = (exp < -1) || ! doIncrement ||
                softfloat_lt128(sig64, sig0, UINT64_C(0x0001FFFFFFFFFFFF), UINT64_C(0xFFFFFFFFFFFFFFFF));
            sig128Extra = softfloat_shiftRightJam128Extra(sig64, sig0, sigExtra, -exp);
            sig64 = sig128Extra.v.v64;
            sig0  = sig128Extra.v.v0;
            sigExtra = sig128Extra.extra;
            exp = 0;
            if (isTiny && sigExtra) {
                softfloat_raiseFlags(status, softfloat_flag_underflow);
            }
            doIncrement = (UINT64_C(0x8000000000000000) <= sigExtra);
            if (! roundNearEven && (roundingMode != softfloat_round_near_maxMag)) {
                doIncrement =
                    (roundingMode == (sign ? softfloat_round_min : softfloat_round_max))
                        && sigExtra;
            }
        } else if ((0x7FFD < exp) || ((exp == 0x7FFD)
                    && softfloat_eq128(sig64, sig0, UINT64_C(0x0001FFFFFFFFFFFF), UINT64_C(0xFFFFFFFFFFFFFFFF))
                    && doIncrement)
       ) {
            /*----------------------------------------------------------------
            | When the overflow exception is unmasked the x87 delivers the
            | true significand with the exponent biased down by 0x6000, so the
            | subsequent conversion to extF80 sees the wrapped value.  If a
            | single wrap does not bring the exponent back in range, fall
            | through to the masked-style clamp below.
            *----------------------------------------------------------------*/
            if (! softfloat_isMaskedException(status, softfloat_flag_overflow)) {
                softfloat_raiseFlags(status, softfloat_flag_overflow);
                exp -= 0x6000;
            }
            if ((0x7FFD < exp) || ((exp == 0x7FFD)
                    && softfloat_eq128(sig64, sig0, UINT64_C(0x0001FFFFFFFFFFFF), UINT64_C(0xFFFFFFFFFFFFFFFF))
                    && doIncrement)
           ) {
                softfloat_raiseFlags(status, softfloat_flag_overflow | softfloat_flag_inexact);
                if (roundNearEven
                    || (roundingMode == softfloat_round_near_maxMag)
                    || (roundingMode == (sign ? softfloat_round_min : softfloat_round_max))
               ) {
                    z.v64 = packToF128UI64(sign, 0x7FFF, 0);
                    z.v0  = 0;
                    softfloat_setRoundingUp(status);
                } else {
                    z.v64 = packToF128UI64(sign, 0x7FFE, UINT64_C(0x0000FFFFFFFFFFFF));
                    z.v0  = UINT64_C(0xFFFFFFFFFFFFFFFF);
                }
                return z;
            }
        }
    }
    /*------------------------------------------------------------------------
    | Round to odd preserves inexactness for a later rounding to a format at
    | least two bits narrower by setting the least significant retained bit.
    *------------------------------------------------------------------------*/
    if (sigExtra) {
        softfloat_raiseFlags(status, softfloat_flag_inexact);
        if (roundingMode == softfloat_round_odd) sig0 |= 1;
    }
    if (doIncrement) {
        uint64_t sig64Exact = sig64, sig0Exact = sig0;
        sig128 = softfloat_add128(sig64, sig0, 0, 1);
        sig64 = sig128.v64;
        sig0 = sig128.v0 & ~(uint64_t) (! (sigExtra & UINT64_C(0x7FFFFFFFFFFFFFFF)) & roundNearEven);
        if (softfloat_lt128(sig64Exact, sig0Exact, sig64, sig0))
            softfloat_setRoundingUp(status);
    } else {
        if (! (sig64 | sig0)) exp = 0;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    z.v64 = packToF128UI64(sign, exp, sig64);
    z.v0  = sig0;
    return z;
}


/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Convenience overload preserving the historical interface: the rounding
| direction is taken from the mode currently programmed in 'status'.
*----------------------------------------------------------------------------*/
inline float128_t softfloat_normRoundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, struct softfloat_status_t *status)
{
    return softfloat_normRoundPackToF128(sign, exp, sig64, sig0, softfloat_getRoundingMode(status), status->extF80_roundingPrecision, status);
}

inline float128_t softfloat_normRoundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, uint8_t roundingMode, struct softfloat_status_t *status)
{
    return softfloat_normRoundPackToF128(sign, exp, sig64, sig0, roundingMode, status->extF80_roundingPrecision, status);
}

inline float128_t softfloat_normRoundPackToF128(bool sign, int32_t exp, uint64_t sig64, uint64_t sig0, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    int8_t shiftDist;
    struct uint128 sig128;
    uint64_t sigExtra;
    struct uint128_extra sig128Extra;
    float128_t z;

    if (! sig64) {
        exp -= 64;
        sig64 = sig0;
        sig0 = 0;
    }
    shiftDist = softfloat_countLeadingZeros64(sig64) - 15;
    exp -= shiftDist;
    if (0 <= shiftDist) {
        if (shiftDist) {
            sig128 = softfloat_shortShiftLeft128(sig64, sig0, shiftDist);
            sig64 = sig128.v64;
            sig0  = sig128.v0;
        }
        /* the fast path skips roundPackToF128; take it only when no narrow
           float128_t precision clamp is in effect there */
        if ((uint32_t) exp < 0x7FFD
                && (roundingPrecision < 83 || roundingPrecision > 127)) {
            z.v64 = packToF128UI64(sign, sig64 | sig0 ? exp : 0, sig64);
            z.v0  = sig0;
            return z;
        }
        sigExtra = 0;
    } else {
        sig128Extra = softfloat_shortShiftRightJam128Extra(sig64, sig0, 0, -shiftDist);
        sig64 = sig128Extra.v.v64;
        sig0  = sig128Extra.v.v0;
        sigExtra = sig128Extra.extra;
    }
    return softfloat_roundPackToF128(sign, exp, sig64, sig0, sigExtra, roundingMode, roundingPrecision, status);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Interpreting the unsigned integer formed from concatenating `uiA64' and
| `uiA0' as a 128-bit floating-point value, and likewise interpreting the
| unsigned integer formed from concatenating `uiB64' and `uiB0' as another
| 128-bit floating-point value, and assuming at least on of these floating-
| point values is a NaN, returns the bit pattern of the combined NaN result.
| If either original floating-point value is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
inline struct uint128
 softfloat_propagateNaNF128UI(
     uint64_t uiA64,
     uint64_t uiA0,
     uint64_t uiB64,
     uint64_t uiB0,
     struct softfloat_status_t *status
)
{
    struct uint128 uiZ;

    bool isSigNaNA = softfloat_isSigNaNF128UI(uiA64, uiA0);
    if (isSigNaNA || softfloat_isSigNaNF128UI(uiB64, uiB0)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        if (isSigNaNA) goto returnNonsigA;
    }
    if (isNaNF128UI(uiA64, uiA0)) {
 returnNonsigA:
        uiZ.v64 = uiA64;
        uiZ.v0  = uiA0;
    } else {
        uiZ.v64 = uiB64;
        uiZ.v0  = uiB0;
    }
    uiZ.v64 |= UINT64_C(0x0000800000000000);
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2018 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Interpreting the unsigned integer formed from concatenating 'uiA64' and
| 'uiA0' as an 80-bit extended floating-point value, and likewise interpreting
| the unsigned integer formed from concatenating 'uiB64' and 'uiB0' as another
| 80-bit extended floating-point value, and assuming at least on of these
| floating-point values is a NaN, returns the bit pattern of the combined NaN
| result.  If either original floating-point value is a signaling NaN, the
| invalid exception is raised.
*----------------------------------------------------------------------------*/
inline extFloat80_t
 softfloat_propagateNaNExtF80UI(
     uint16_t uiA64,
     uint64_t uiA0,
     uint16_t uiB64,
     uint64_t uiB0,
     struct softfloat_status_t *status)
{
    bool isSigNaNA, isSigNaNB;
    uint64_t uiNonsigA0, uiNonsigB0;
    uint16_t uiMagA64, uiMagB64;
    extFloat80_t z;

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    isSigNaNA = softfloat_isSigNaNExtF80UI(uiA64, uiA0);
    isSigNaNB = softfloat_isSigNaNExtF80UI(uiB64, uiB0);
    /*------------------------------------------------------------------------
    | Make NaNs non-signaling.
    *------------------------------------------------------------------------*/
    uiNonsigA0 = uiA0 | UINT64_C(0xC000000000000000);
    uiNonsigB0 = uiB0 | UINT64_C(0xC000000000000000);
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (isSigNaNA | isSigNaNB) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        if (isSigNaNA) {
            if (isSigNaNB) goto returnLargerMag;
            if (isNaNExtF80UI(uiB64, uiB0)) goto returnB;
            goto returnA;
        } else {
            if (isNaNExtF80UI(uiA64, uiA0)) goto returnA;
            goto returnB;
        }
    }
 returnLargerMag:
    uiMagA64 = uiA64 & 0x7FFF;
    uiMagB64 = uiB64 & 0x7FFF;
    if (uiMagA64 < uiMagB64) goto returnB;
    if (uiMagB64 < uiMagA64) goto returnA;
    if (uiA0 < uiB0) goto returnB;
    if (uiB0 < uiA0) goto returnA;
    if (uiA64 < uiB64) goto returnA;
 returnB:
    z.signExp = uiB64;
    z.signif  = uiNonsigB0;
    return z;
 returnA:
    z.signExp = uiA64;
    z.signif  = uiNonsigA0;
    return z;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by `aPtr' into an 80-bit extended
| floating-point NaN, and returns the bit pattern of this value as an unsigned
| integer.
*----------------------------------------------------------------------------*/
inline struct uint128 softfloat_commonNaNToExtF80UI(const struct commonNaN *aPtr)
{
    struct uint128 uiZ;

    uiZ.v64 = (uint16_t) aPtr->sign<<15 | 0x7FFF;
    uiZ.v0 = UINT64_C(0xC000000000000000) | aPtr->v64>>1;
    return uiZ;
}

/*----------------------------------------------------------------------------
| Assuming the unsigned integer formed from concatenating `uiA64' and `uiA0'
| has the bit pattern of an 80-bit extended floating-point NaN, converts
| this NaN to the common NaN form, and stores the resulting common NaN at the
| location pointed to by `zPtr'.  If the NaN is a signaling NaN, the invalid
| exception is raised.
*----------------------------------------------------------------------------*/
inline void softfloat_extF80UIToCommonNaN(uint16_t uiA64, uint64_t uiA0, struct commonNaN *zPtr, struct softfloat_status_t *status)
{
    if (softfloat_isSigNaNExtF80UI(uiA64, uiA0)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
    }
    zPtr->sign = uiA64>>15;
    zPtr->v64  = uiA0<<1;
    zPtr->v0   = 0;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Converts the common NaN pointed to by `aPtr' into a 128-bit floating-point
| NaN, and returns the bit pattern of this value as an unsigned integer.
*----------------------------------------------------------------------------*/
inline struct uint128 softfloat_commonNaNToF128UI(const struct commonNaN *aPtr)
{
    struct uint128 uiZ;

    uiZ = softfloat_shortShiftRight128(aPtr->v64, aPtr->v0, 16);
    uiZ.v64 |= (uint64_t) aPtr->sign<<63 | UINT64_C(0x7FFF800000000000);
    return uiZ;
}

/*----------------------------------------------------------------------------
| Assuming the unsigned integer formed from concatenating `uiA64' and `uiA0'
| has the bit pattern of a 128-bit floating-point NaN, converts this NaN to
| the common NaN form, and stores the resulting common NaN at the location
| pointed to by `zPtr'.  If the NaN is a signaling NaN, the invalid exception
| is raised.
*----------------------------------------------------------------------------*/
inline void
 softfloat_f128UIToCommonNaN(uint64_t uiA64, uint64_t uiA0, struct commonNaN *zPtr, struct softfloat_status_t *status)
{
    struct uint128 NaNSig;

    if (softfloat_isSigNaNF128UI(uiA64, uiA0)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
    }
    NaNSig = softfloat_shortShiftLeft128(uiA64, uiA0, 16);
    zPtr->sign = uiA64>>63;
    zPtr->v64  = NaNSig.v64;
    zPtr->v0   = NaNSig.v0;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline bool f16_isNaN(float16 a)
{
    return isNaNF16UI(a);
}

inline bool f32_isNaN(float32 a)
{
    return isNaNF32UI(a);
}

inline bool f64_isNaN(float64 a)
{
    return isNaNF64UI(a);
}

inline bool extF80_isNaN(extFloat80_t a)
{
    return isNaNExtF80UI(a.signExp, a.signif);
}

inline bool f128_isNaN(float128_t a)
{
    return isNaNF128UI(a.v64, a.v0);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline bool f16_isSignalingNaN(float16 a)
{
    return softfloat_isSigNaNF16UI(a);
}

inline bool f32_isSignalingNaN(float32 a)
{
    return softfloat_isSigNaNF32UI(a);
}

inline bool f64_isSignalingNaN(float64 a)
{
    return softfloat_isSigNaNF64UI(a);
}

inline bool extF80_isSignalingNaN(extFloat80_t a)
{
    return softfloat_isSigNaNExtF80UI(a.signExp, a.signif);
}

inline bool f128_isSignalingNaN(float128_t a)
{
    return softfloat_isSigNaNF128UI(a.v64, a.v0);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t softfloat_addMagsF128(uint64_t uiA64, uint64_t uiA0, uint64_t uiB64, uint64_t uiB0, bool signZ, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    int32_t expA;
    struct uint128 sigA;
    int32_t expB;
    struct uint128 sigB;
    int32_t expDiff;
    struct uint128 uiZ, sigZ;
    int32_t expZ;
    uint64_t sigZExtra;
    struct uint128_extra sig128Extra;

    expA = expF128UI64(uiA64);
    sigA.v64 = fracF128UI64(uiA64);
    sigA.v0  = uiA0;
    expB = expF128UI64(uiB64);
    sigB.v64 = fracF128UI64(uiB64);
    sigB.v0  = uiB0;
    expDiff = expA - expB;
    if (! expDiff) {
        if (expA == 0x7FFF) {
            if (sigA.v64 | sigA.v0 | sigB.v64 | sigB.v0) goto propagateNaN;
            uiZ.v64 = uiA64;
            uiZ.v0  = uiA0;
            return uiZ;
        }
        sigZ = softfloat_add128(sigA.v64, sigA.v0, sigB.v64, sigB.v0);
        if (! expA) {
            uiZ.v64 = packToF128UI64(signZ, 0, sigZ.v64);
            uiZ.v0  = sigZ.v0;
            return uiZ;
        }
        expZ = expA;
        sigZ.v64 |= UINT64_C(0x0002000000000000);
        sigZExtra = 0;
        goto shiftRight1;
    }
    if (expDiff < 0) {
        if (expB == 0x7FFF) {
            if (sigB.v64 | sigB.v0) goto propagateNaN;
            uiZ.v64 = packToF128UI64(signZ, 0x7FFF, 0);
            uiZ.v0  = 0;
            return uiZ;
        }
        expZ = expB;
        if (expA) {
            sigA.v64 |= UINT64_C(0x0001000000000000);
        } else {
            ++expDiff;
            sigZExtra = 0;
            if (! expDiff) goto newlyAligned;
        }
        sig128Extra =
            softfloat_shiftRightJam128Extra(sigA.v64, sigA.v0, 0, -expDiff);
        sigA = sig128Extra.v;
        sigZExtra = sig128Extra.extra;
    } else {
        if (expA == 0x7FFF) {
            if (sigA.v64 | sigA.v0) goto propagateNaN;
            uiZ.v64 = uiA64;
            uiZ.v0  = uiA0;
            return uiZ;
        }
        expZ = expA;
        if (expB) {
            sigB.v64 |= UINT64_C(0x0001000000000000);
        } else {
            --expDiff;
            sigZExtra = 0;
            if (! expDiff) goto newlyAligned;
        }
        sig128Extra = softfloat_shiftRightJam128Extra(sigB.v64, sigB.v0, 0, expDiff);
        sigB = sig128Extra.v;
        sigZExtra = sig128Extra.extra;
    }
 newlyAligned:
    sigZ =
        softfloat_add128(
            sigA.v64 | UINT64_C(0x0001000000000000),
            sigA.v0,
            sigB.v64,
            sigB.v0
       );
    --expZ;
    if (sigZ.v64 < UINT64_C(0x0002000000000000)) goto roundAndPack;
    ++expZ;
 shiftRight1:
    sig128Extra = softfloat_shortShiftRightJam128Extra(sigZ.v64, sigZ.v0, sigZExtra, 1);
    sigZ = sig128Extra.v;
    sigZExtra = sig128Extra.extra;
 roundAndPack:
    return
        softfloat_roundPackToF128(signZ, expZ, sigZ.v64, sigZ.v0, sigZExtra, roundingMode, roundingPrecision, status);
 propagateNaN:
    uiZ = softfloat_propagateNaNF128UI(uiA64, uiA0, uiB64, uiB0, status);
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t
 softfloat_subMagsF128(
     uint64_t uiA64,
     uint64_t uiA0,
     uint64_t uiB64,
     uint64_t uiB0,
     bool signZ,
     uint8_t roundingMode,
     uint8_t roundingPrecision,
     struct softfloat_status_t *status
)
{
    int32_t expA;
    struct uint128 sigA;
    int32_t expB;
    struct uint128 sigB, sigZ;
    int32_t expDiff, expZ;
    struct uint128 uiZ;

    expA = expF128UI64(uiA64);
    sigA.v64 = fracF128UI64(uiA64);
    sigA.v0  = uiA0;
    expB = expF128UI64(uiB64);
    sigB.v64 = fracF128UI64(uiB64);
    sigB.v0  = uiB0;
    sigA = softfloat_shortShiftLeft128(sigA.v64, sigA.v0, 4);
    sigB = softfloat_shortShiftLeft128(sigB.v64, sigB.v0, 4);
    expDiff = expA - expB;
    if (0 < expDiff) goto expABigger;
    if (expDiff < 0) goto expBBigger;
    if (expA == 0x7FFF) {
        if (sigA.v64 | sigA.v0 | sigB.v64 | sigB.v0) goto propagateNaN;
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        uiZ.v64 = defaultNaNF128UI64;
        uiZ.v0  = defaultNaNF128UI0;
        return uiZ;
    }
    expZ = expA;
    if (! expZ) expZ = 1;
    if (sigB.v64 < sigA.v64) goto aBigger;
    if (sigA.v64 < sigB.v64) goto bBigger;
    if (sigB.v0 < sigA.v0) goto aBigger;
    if (sigA.v0 < sigB.v0) goto bBigger;
    uiZ.v64 = packToF128UI64((roundingMode == softfloat_round_min), 0, 0);
    uiZ.v0 = 0;
    return uiZ;
 expBBigger:
    if (expB == 0x7FFF) {
        if (sigB.v64 | sigB.v0) goto propagateNaN;
        uiZ.v64 = packToF128UI64(signZ ^ 1, 0x7FFF, 0);
        uiZ.v0  = 0;
        return uiZ;
    }
    if (expA) {
        sigA.v64 |= UINT64_C(0x0010000000000000);
    } else {
        ++expDiff;
        if (! expDiff) goto newlyAlignedBBigger;
    }
    sigA = softfloat_shiftRightJam128(sigA.v64, sigA.v0, -expDiff);
 newlyAlignedBBigger:
    expZ = expB;
    sigB.v64 |= UINT64_C(0x0010000000000000);
 bBigger:
    signZ = ! signZ;
    sigZ = softfloat_sub128(sigB.v64, sigB.v0, sigA.v64, sigA.v0);
    goto normRoundPack;
 expABigger:
    if (expA == 0x7FFF) {
        if (sigA.v64 | sigA.v0) goto propagateNaN;
        uiZ.v64 = uiA64;
        uiZ.v0  = uiA0;
        return uiZ;
    }
    if (expB) {
        sigB.v64 |= UINT64_C(0x0010000000000000);
    } else {
        --expDiff;
        if (! expDiff) goto newlyAlignedABigger;
    }
    sigB = softfloat_shiftRightJam128(sigB.v64, sigB.v0, expDiff);
 newlyAlignedABigger:
    expZ = expA;
    sigA.v64 |= UINT64_C(0x0010000000000000);
 aBigger:
    sigZ = softfloat_sub128(sigA.v64, sigA.v0, sigB.v64, sigB.v0);
 normRoundPack:
    return softfloat_normRoundPackToF128(signZ, expZ - 5, sigZ.v64, sigZ.v0, roundingMode, roundingPrecision, status);
 propagateNaN:
    uiZ = softfloat_propagateNaNF128UI(uiA64, uiA0, uiB64, uiB0, status);
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


extern float128_t
 softfloat_addMagsF128(uint64_t, uint64_t, uint64_t, uint64_t, bool, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);
extern float128_t
 softfloat_subMagsF128(uint64_t, uint64_t, uint64_t, uint64_t, bool, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *);

inline float128_t f128_add(float128_t a, float128_t b, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    uint64_t uiA64 = a.v64, uiA0 = a.v0;
    uint64_t uiB64 = b.v64, uiB0 = b.v0;
    bool signA = signF128UI64(uiA64);
    bool signB = signF128UI64(uiB64);

    if (signA == signB)
        return softfloat_addMagsF128(uiA64, uiA0, uiB64, uiB0, signA, roundingMode, roundingPrecision, status);
    else
        return softfloat_subMagsF128(uiA64, uiA0, uiB64, uiB0, signA, roundingMode, roundingPrecision, status);
}

inline float128_t f128_sub(float128_t a, float128_t b, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    uint64_t uiA64 = a.v64, uiA0 = a.v0;
    uint64_t uiB64 = b.v64, uiB0 = b.v0;
    bool signA = signF128UI64(uiA64);
    bool signB = signF128UI64(uiB64);

    if (signA == signB)
        return softfloat_subMagsF128(uiA64, uiA0, uiB64, uiB0, signA, roundingMode, roundingPrecision, status);
    else
        return softfloat_addMagsF128(uiA64, uiA0, uiB64, uiB0, signA, roundingMode, roundingPrecision, status);
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t f128_mul(float128_t a, float128_t b, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    uint64_t uiA64, uiA0;
    bool signA;
    int32_t expA;
    struct uint128 sigA;
    uint64_t uiB64, uiB0;
    bool signB;
    int32_t expB;
    struct uint128 sigB;
    bool signZ;
    uint64_t magBits;
    struct exp32_sig128 normExpSig;
    int32_t expZ;
    uint64_t sig256Z[4];
    uint64_t sigZExtra;
    struct uint128 sigZ;
    struct uint128_extra sig128Extra;
    struct uint128 uiZ;

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    uiA64 = a.v64;
    uiA0  = a.v0;
    signA = signF128UI64(uiA64);
    expA  = expF128UI64(uiA64);
    sigA.v64 = fracF128UI64(uiA64);
    sigA.v0  = uiA0;
    uiB64 = b.v64;
    uiB0  = b.v0;
    signB = signF128UI64(uiB64);
    expB  = expF128UI64(uiB64);
    sigB.v64 = fracF128UI64(uiB64);
    sigB.v0  = uiB0;
    signZ = signA ^ signB;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (expA == 0x7FFF) {
        if ((sigA.v64 | sigA.v0) || ((expB == 0x7FFF) && (sigB.v64 | sigB.v0))) {
            goto propagateNaN;
        }
        magBits = expB | sigB.v64 | sigB.v0;
        goto infArg;
    }
    if (expB == 0x7FFF) {
        if (sigB.v64 | sigB.v0) goto propagateNaN;
        magBits = expA | sigA.v64 | sigA.v0;
        goto infArg;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (! expA) {
        if (! (sigA.v64 | sigA.v0)) goto zero;
        normExpSig = softfloat_normSubnormalF128Sig(sigA.v64, sigA.v0);
        expA = normExpSig.exp;
        sigA = normExpSig.sig;
    }
    if (! expB) {
        if (! (sigB.v64 | sigB.v0)) goto zero;
        normExpSig = softfloat_normSubnormalF128Sig(sigB.v64, sigB.v0);
        expB = normExpSig.exp;
        sigB = normExpSig.sig;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    expZ = expA + expB - 0x4000;
    sigA.v64 |= UINT64_C(0x0001000000000000);
    sigB = softfloat_shortShiftLeft128(sigB.v64, sigB.v0, 16);
    softfloat_mul128To256M(sigA.v64, sigA.v0, sigB.v64, sigB.v0, sig256Z);
    sigZExtra = sig256Z[indexWord(4, 1)] | (sig256Z[indexWord(4, 0)] != 0);
    sigZ = softfloat_add128(sig256Z[indexWord(4, 3)], sig256Z[indexWord(4, 2)], sigA.v64, sigA.v0);
    if (UINT64_C(0x0002000000000000) <= sigZ.v64) {
        ++expZ;
        sig128Extra = softfloat_shortShiftRightJam128Extra(sigZ.v64, sigZ.v0, sigZExtra, 1);
        sigZ = sig128Extra.v;
        sigZExtra = sig128Extra.extra;
    }
    return
        softfloat_roundPackToF128(signZ, expZ, sigZ.v64, sigZ.v0, sigZExtra, roundingMode, roundingPrecision, status);
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 propagateNaN:
    uiZ = softfloat_propagateNaNF128UI(uiA64, uiA0, uiB64, uiB0, status);
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 infArg:
    if (! magBits) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        uiZ.v64 = defaultNaNF128UI64;
        uiZ.v0  = defaultNaNF128UI0;
        return uiZ;
    }
    uiZ.v64 = packToF128UI64(signZ, 0x7FFF, 0);
    uiZ.v0 = 0;
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 zero:
    uiZ.v64 = packToF128UI64(signZ, 0, 0);
    uiZ.v0 = 0;
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t f128_div(float128_t a, float128_t b, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    uint64_t uiA64, uiA0;
    bool signA;
    int32_t expA;
    struct uint128 sigA;
    uint64_t uiB64, uiB0;
    bool signB;
    int32_t expB;
    struct uint128 sigB;
    bool signZ;
    struct exp32_sig128 normExpSig;
    int32_t expZ;
    struct uint128 rem;
    uint32_t recip32;
    int ix;
    uint64_t q64;
    uint32_t q;
    struct uint128 term;
    uint32_t qs[3];
    uint64_t sigZExtra;
    struct uint128 sigZ, uiZ;

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    uiA64 = a.v64;
    uiA0  = a.v0;
    signA = signF128UI64(uiA64);
    expA  = expF128UI64(uiA64);
    sigA.v64 = fracF128UI64(uiA64);
    sigA.v0  = uiA0;
    uiB64 = b.v64;
    uiB0  = b.v0;
    signB = signF128UI64(uiB64);
    expB  = expF128UI64(uiB64);
    sigB.v64 = fracF128UI64(uiB64);
    sigB.v0  = uiB0;
    signZ = signA ^ signB;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (expA == 0x7FFF) {
        if (sigA.v64 | sigA.v0) goto propagateNaN;
        if (expB == 0x7FFF) {
            if (sigB.v64 | sigB.v0) goto propagateNaN;
            goto invalid;
        }
        goto infinity;
    }
    if (expB == 0x7FFF) {
        if (sigB.v64 | sigB.v0) goto propagateNaN;
        goto zero;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (! expB) {
        if (! (sigB.v64 | sigB.v0)) {
            if (! (expA | sigA.v64 | sigA.v0)) goto invalid;
            softfloat_raiseFlags(status, softfloat_flag_infinite);
            goto infinity;
        }
        normExpSig = softfloat_normSubnormalF128Sig(sigB.v64, sigB.v0);
        expB = normExpSig.exp;
        sigB = normExpSig.sig;
    }
    if (! expA) {
        if (! (sigA.v64 | sigA.v0)) goto zero;
        normExpSig = softfloat_normSubnormalF128Sig(sigA.v64, sigA.v0);
        expA = normExpSig.exp;
        sigA = normExpSig.sig;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    expZ = expA - expB + 0x3FFE;
    sigA.v64 |= UINT64_C(0x0001000000000000);
    sigB.v64 |= UINT64_C(0x0001000000000000);
    rem = sigA;
    if (softfloat_lt128(sigA.v64, sigA.v0, sigB.v64, sigB.v0)) {
        --expZ;
        rem = softfloat_add128(sigA.v64, sigA.v0, sigA.v64, sigA.v0);
    }
    recip32 = softfloat_approxRecip32_1(sigB.v64>>17);
    ix = 3;
    for (;;) {
        q64 = (uint64_t) (uint32_t) (rem.v64>>19) * recip32;
        q = (q64 + 0x80000000)>>32;
        --ix;
        if (ix < 0) break;
        rem = softfloat_shortShiftLeft128(rem.v64, rem.v0, 29);
        term = softfloat_mul128By32(sigB.v64, sigB.v0, q);
        rem = softfloat_sub128(rem.v64, rem.v0, term.v64, term.v0);
        if (rem.v64 & UINT64_C(0x8000000000000000)) {
            --q;
            rem = softfloat_add128(rem.v64, rem.v0, sigB.v64, sigB.v0);
        }
        qs[ix] = q;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (((q + 1) & 7) < 2) {
        rem = softfloat_shortShiftLeft128(rem.v64, rem.v0, 29);
        term = softfloat_mul128By32(sigB.v64, sigB.v0, q);
        rem = softfloat_sub128(rem.v64, rem.v0, term.v64, term.v0);
        if (rem.v64 & UINT64_C(0x8000000000000000)) {
            --q;
            rem = softfloat_add128(rem.v64, rem.v0, sigB.v64, sigB.v0);
        } else if (softfloat_le128(sigB.v64, sigB.v0, rem.v64, rem.v0)) {
            ++q;
            rem = softfloat_sub128(rem.v64, rem.v0, sigB.v64, sigB.v0);
        }
        if (rem.v64 | rem.v0) q |= 1;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    sigZExtra = (uint64_t) ((uint64_t) q<<60);
    term = softfloat_shortShiftLeft128(0, qs[1], 54);
    sigZ = softfloat_add128((uint64_t) qs[2]<<19, ((uint64_t) qs[0]<<25) + (q>>4), term.v64, term.v0);
    return
        softfloat_roundPackToF128(signZ, expZ, sigZ.v64, sigZ.v0, sigZExtra, roundingMode, roundingPrecision, status);
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 propagateNaN:
    uiZ = softfloat_propagateNaNF128UI(uiA64, uiA0, uiB64, uiB0, status);
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 invalid:
    softfloat_raiseFlags(status, softfloat_flag_invalid);
    uiZ.v64 = defaultNaNF128UI64;
    uiZ.v0  = defaultNaNF128UI0;
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 infinity:
    uiZ.v64 = packToF128UI64(signZ, 0x7FFF, 0);
    uiZ.v0 = 0;
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 zero:
    uiZ.v64 = packToF128UI64(signZ, 0, 0);
    uiZ.v0 = 0;
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Multiply the quadruple-precision value 'a' by the extended double-precision
| value 'b' and return a quadruple-precision product.
|
| This is 'f128_mul' with its right operand delivered in the 80-bit format: 'b'
| is decoded like an extF80 (explicit integer bit, 64-bit significand, possible
| pseudo-denormal) and its 63-bit fraction is dropped into the same position
| 'f128_mul' would use, so the exact product is formed and rounded once, by
| 'softfloat_roundPackToF128', exactly as for a quad * quad multiply.  The
| 'roundingMode' and every exception flag behave as in 'f128_mul' (a denormal
| operand additionally raises the denormal flag, as the elementary-function
| callers require).
*----------------------------------------------------------------------------*/

inline float128_t f128_mul_by_extF80(float128_t a, extFloat80_t b, uint8_t roundingMode, uint8_t roundingPrecision, struct softfloat_status_t *status)
{
    uint64_t uiA64, uiA0;
    bool signA;
    int32_t expA;
    struct uint128 sigA;
    uint16_t uiB64;
    uint64_t uiB0;
    bool signB;
    int32_t expB;
    uint64_t sigB;
    bool signZ;
    uint64_t magBits;
    struct exp32_sig128 normExpSigA;
    struct exp32_sig64 normExpSigB;
    int32_t expZ;
    uint64_t sig256Z[4];
    uint64_t sigZExtra;
    struct uint128 sigZ;
    struct uint128_extra sig128Extra;
    struct uint128 uiZ;

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    uiA64 = a.v64;
    uiA0  = a.v0;
    signA = signF128UI64(uiA64);
    expA  = expF128UI64(uiA64);
    sigA.v64 = fracF128UI64(uiA64);
    sigA.v0  = uiA0;
    uiB64 = b.signExp;
    uiB0  = b.signif;
    signB = signExtF80UI64(uiB64);
    expB  = expExtF80UI64(uiB64);
    sigB  = uiB0;
    signZ = signA ^ signB;
    /*------------------------------------------------------------------------
    | Reject the unsupported extended double-precision encodings of 'b'.
    *------------------------------------------------------------------------*/
    if (extF80_isUnsupported(b)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        uiZ.v64 = defaultNaNF128UI64;
        uiZ.v0  = defaultNaNF128UI0;
        return uiZ;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (expA == 0x7FFF) {
        if ((sigA.v64 | sigA.v0) || ((expB == 0x7FFF) && (sigB & UINT64_C(0x7FFFFFFFFFFFFFFF)))) {
            goto propagateNaN;
        }
        magBits = expB | sigB;
        goto infArg;
    }
    if (expB == 0x7FFF) {
        if (sigB & UINT64_C(0x7FFFFFFFFFFFFFFF)) goto propagateNaN;
        magBits = expA | sigA.v64 | sigA.v0;
        goto infArg;
    }
    /*------------------------------------------------------------------------
    | Decode 'a' (quadruple precision).
    *------------------------------------------------------------------------*/
    if (! expA) {
        if (! (sigA.v64 | sigA.v0)) goto zero;
        softfloat_raiseFlags(status, softfloat_flag_denormal);
        normExpSigA = softfloat_normSubnormalF128Sig(sigA.v64, sigA.v0);
        expA = normExpSigA.exp;
        sigA = normExpSigA.sig;
    }
    /*------------------------------------------------------------------------
    | Decode 'b' (extended double precision): pseudo-denormals become normal
    | at exponent 1, true denormals are normalized.
    *------------------------------------------------------------------------*/
    if (! expB) {
        if (! sigB) goto zero;
        softfloat_raiseFlags(status, softfloat_flag_denormal);
        expB = 1;
    }
    if (! (sigB & UINT64_C(0x8000000000000000))) {
        normExpSigB = softfloat_normSubnormalExtF80Sig(sigB);
        expB += normExpSigB.exp;
        sigB = normExpSigB.sig;
    }
    /*------------------------------------------------------------------------
    | Form the exact product.  sigA is a 113-bit significand (unit bit at bit
    | 112); 'b's 63-bit fraction is placed exactly where f128_mul would place a
    | 128-bit operand's fraction after its 16-bit left shift, and the implicit
    | integer bit of 'b' is added back as the '+ sigA' term.
    *------------------------------------------------------------------------*/
    expZ = expA + expB - 0x4000;
    sigA.v64 |= UINT64_C(0x0001000000000000);
    softfloat_mul128To256M(sigA.v64, sigA.v0, (sigB & UINT64_C(0x7FFFFFFFFFFFFFFF)) << 1, 0, sig256Z);
    sigZExtra = sig256Z[indexWord(4, 1)] | (sig256Z[indexWord(4, 0)] != 0);
    sigZ = softfloat_add128(sig256Z[indexWord(4, 3)], sig256Z[indexWord(4, 2)], sigA.v64, sigA.v0);
    if (UINT64_C(0x0002000000000000) <= sigZ.v64) {
        ++expZ;
        sig128Extra = softfloat_shortShiftRightJam128Extra(sigZ.v64, sigZ.v0, sigZExtra, 1);
        sigZ = sig128Extra.v;
        sigZExtra = sig128Extra.extra;
    }
    return
        softfloat_roundPackToF128(signZ, expZ, sigZ.v64, sigZ.v0, sigZExtra, roundingMode, roundingPrecision, status);
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 propagateNaN:
    {
        float128_t bf = extF80_to_f128(b, status);
        uiZ = softfloat_propagateNaNF128UI(uiA64, uiA0, bf.v64, bf.v0, status);
    }
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 infArg:
    if (! magBits) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        uiZ.v64 = defaultNaNF128UI64;
        uiZ.v0  = defaultNaNF128UI0;
        return uiZ;
    }
    if ((! expA && (sigA.v64 | sigA.v0)) || (! expB && sigB))
        softfloat_raiseFlags(status, softfloat_flag_denormal);
    uiZ.v64 = packToF128UI64(signZ, 0x7FFF, 0);
    uiZ.v0  = 0;
    return uiZ;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
 zero:
    uiZ.v64 = packToF128UI64(signZ, 0, 0);
    uiZ.v0  = 0;
    return uiZ;
}

/*============================================================================

This C source file is an extension to the SoftFloat IEEE Floating-Point
Arithmetic Package, Release 3e, written for Bochs (x86 architecture simulator).

Round the significand of a float128_t value to a narrower precision in place.

=============================================================================*/


/*----------------------------------------------------------------------------
| Round the float128_t value 'a' to 'roundingPrecision' using 'roundingMode',
| leaving the result in float128_t format.
|
| 'roundingPrecision' is the x87-style precision selector: the retained
| significand is (roundingPrecision - 16) bits wide -
|
|     80  ->  64-bit significand   (extended precision, the x87 register width)
|     83  ->  67-bit significand   (x87 transcendental internal "wide" format)
|     64  ->  48-bit significand
|     32  ->  16-bit significand
|
| A value of 128 or more leaves 'a' untouched (the full 113-bit significand is
| already at least that wide).
|
| Only the inexact flag is reported (plus overflow if a round-up carries the
| value past the largest finite float128_t).  This is a pure significand
| narrowing: it does not model the x87 register-range overflow/underflow or the
| C1 round-up bit - those belong to the instruction's final store, not to the
| intermediate roundings this routine performs.
*----------------------------------------------------------------------------*/

inline float128_t f128_round(float128_t a, uint8_t roundingPrecision, uint8_t roundingMode, struct softfloat_status_t *status)
{
    if (roundingPrecision >= 128)
        return a;

    bool sign      = signF128UI64(a.v64);
    int32_t exp    = expF128UI64(a.v64);
    uint64_t sigHi = fracF128UI64(a.v64);
    uint64_t sigLo = a.v0;

    /*------------------------------------------------------------------------
    | NaN / infinity pass through unchanged; so does a zero.
    *------------------------------------------------------------------------*/
    if (exp == 0x7FFF) return a;
    if (! (exp | sigHi | sigLo)) return a;

    if (exp)
        sigHi |= UINT64_C(0x0001000000000000);   // restore the implicit integer bit

    /*------------------------------------------------------------------------
    | 'drop' low bits of the 113-bit significand (sigHi:sigLo, integer bit at
    | bit 48 of sigHi) are discarded.  drop = 113 - (roundingPrecision - 16),
    | i.e. 2..97 for roundingPrecision 127..32.
    *------------------------------------------------------------------------*/
    unsigned drop = 129 - roundingPrecision;

    uint64_t loDropMask = (drop >= 64) ? ~UINT64_C(0) : ((UINT64_C(1) << drop) - 1);
    uint64_t hiDropMask = (drop <= 64) ? UINT64_C(0)  : ((UINT64_C(1) << (drop - 64)) - 1);

    bool inexact = ((sigLo & loDropMask) | (sigHi & hiDropMask)) != 0;

    unsigned rpos = drop - 1;                     // position of the round bit
    uint64_t roundBit = (rpos < 64) ? ((sigLo >> rpos) & 1) : ((sigHi >> (rpos - 64)) & 1);
    uint64_t lsb      = (drop < 64) ? ((sigLo >> drop) & 1) : ((sigHi >> (drop - 64)) & 1);
    bool sticky;
    if (rpos < 64)
        sticky = (sigLo & ((UINT64_C(1) << rpos) - 1)) != 0;
    else
        sticky = (sigLo | (sigHi & ((UINT64_C(1) << (rpos - 64)) - 1))) != 0;

    bool inc;
    switch (roundingMode) {
      default: /* softfloat_round_minMag - truncate toward zero */
        inc = false;
        break;
      case softfloat_round_near_even:
        inc = roundBit && (sticky || lsb);
        break;
      case softfloat_round_near_maxMag:
        inc = roundBit != 0;
        break;
      case softfloat_round_min:
        inc = sign && inexact;
        break;
      case softfloat_round_max:
        inc = ! sign && inexact;
        break;
    }

    sigLo &= ~loDropMask;
    sigHi &= ~hiDropMask;

    if (inc) {
        if (drop < 64) {
            uint64_t t = sigLo + (UINT64_C(1) << drop);
            if (t < sigLo) sigHi++;
            sigLo = t;
        } else {
            sigHi += (UINT64_C(1) << (drop - 64));
        }
        if (sigHi & UINT64_C(0x0002000000000000)) {   // significand carried up to 2.0
            sigLo = (sigLo >> 1) | (sigHi << 63);
            sigHi >>= 1;
            exp++;
        }
    }

    if (inexact)
        softfloat_raiseFlags(status, softfloat_flag_inexact);

    float128_t z;
    if (exp >= 0x7FFF) {                            // rounded up out of the finite range
        softfloat_raiseFlags(status, softfloat_flag_overflow | softfloat_flag_inexact);
        z.v64 = packToF128UI64(sign, 0x7FFF, 0);
        z.v0  = 0;
        return z;
    }
    if (exp == 0) {                                 // subnormal (a round-up may have normalised it)
        z.v64 = ((uint64_t) sign << 63) | sigHi;
        z.v0  = sigLo;
        return z;
    }
    z.v64 = ((uint64_t) sign << 63) + ((uint64_t) (exp - 1) << 48) + sigHi;
    z.v0  = sigLo;
    return z;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


/*----------------------------------------------------------------------------
| Converts  a * 2^scale  to extFloat80_t, rounded once to 'roundingMode'.  'a'
| is a finite float128_t (a mantissa) whose true exponent + 'scale' is the
| result exponent and may be anywhere - the transcendental tiny-argument paths
| carry a value that is below the float128_t exponent range as a normal mantissa
| plus a separate exponent.  softfloat_roundPackToExtF80 does the single
| rounding and the whole masked/unmasked underflow-overflow response; a non-zero
| result that lands in the extF80 subnormal range is reported as an underflow
| (the transcendental true value is always inexact).
*----------------------------------------------------------------------------*/
inline extFloat80_t f128_to_extF80(float128_t a, int32_t scale, uint8_t roundingMode, struct softfloat_status_t *status)
{
    uint64_t uiA64, uiA0;
    bool sign;
    int32_t exp;
    uint64_t frac64, frac0;
    struct commonNaN commonNaN;
    struct uint128 uiZ;
    uint16_t uiZ64;
    uint64_t uiZ0;
    struct exp32_sig128 normExpSig;
    struct uint128 sig128;

    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    uiA64 = a.v64;
    uiA0  = a.v0;
    sign   = signF128UI64(uiA64);
    exp    = expF128UI64(uiA64);
    frac64 = fracF128UI64(uiA64);
    frac0  = uiA0;
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (exp == 0x7FFF) {
        if (frac64 | frac0) {
            softfloat_f128UIToCommonNaN(uiA64, uiA0, &commonNaN, status);
            uiZ = softfloat_commonNaNToExtF80UI(&commonNaN);
            uiZ64 = uiZ.v64;
            uiZ0  = uiZ.v0;
        } else {
            uiZ64 = packToExtF80UI64(sign, 0x7FFF);
            uiZ0  = UINT64_C(0x8000000000000000);
        }
        return packToExtF80(uiZ64, uiZ0);
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    if (! exp) {
        if (! (frac64 | frac0)) {
            return packToExtF80(sign, 0, 0);
        }
        normExpSig = softfloat_normSubnormalF128Sig(frac64, frac0);
        exp   = normExpSig.exp;
        frac64 = normExpSig.sig.v64;
        frac0  = normExpSig.sig.v0;
    }
    /*------------------------------------------------------------------------
    *------------------------------------------------------------------------*/
    sig128 = softfloat_shortShiftLeft128(frac64 | UINT64_C(0x0001000000000000), frac0, 15);
    extFloat80_t z =
        softfloat_roundPackToExtF80(sign, exp + scale, sig128.v64, sig128.v0, 80, roundingMode, status);

    /*------------------------------------------------------------------------
    | This conversion is used only to deliver the results of the x87
    | transcendental instructions, whose true value is always inexact.  A
    | non-zero source that lands in the extF80 subnormal range (or rounds to
    | zero) has therefore underflowed - report it even when the delivered
    | significand happens to be exactly representable.
    *------------------------------------------------------------------------*/
    if ((z.signExp & 0x7FFF) == 0)
        softfloat_raiseFlags(status, softfloat_flag_underflow | softfloat_flag_inexact);

    return z;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t extF80_to_f128(extFloat80_t a, struct softfloat_status_t *status)
{
    uint16_t uiA64;
    uint64_t uiA0;
    uint16_t exp;
    uint64_t frac;
    struct commonNaN commonNaN;
    struct uint128 uiZ;
    bool sign;
    struct uint128 frac128;

    // handle unsupported extended double-precision floating encodings
    if (extF80_isUnsupported(a)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        uiZ.v64 = defaultNaNF128UI64;
        uiZ.v0  = defaultNaNF128UI0;
        return uiZ;
    }

    uiA64 = a.signExp;
    uiA0  = a.signif;

    exp = expExtF80UI64(uiA64);
    frac = uiA0 & UINT64_C(0x7FFFFFFFFFFFFFFF);

    if (exp == 0) {
        if (uiA0 != 0) {
          softfloat_raiseFlags(status, softfloat_flag_denormal);
          // fixing pseudo-denormal argument
          if ((uiA0 & UINT64_C(0x8000000000000000)) != 0)
              uiA64 |= 0x1;
        }
    }

    if ((exp == 0x7FFF) && frac) {
        softfloat_extF80UIToCommonNaN(uiA64, uiA0, &commonNaN, status);
        uiZ = softfloat_commonNaNToF128UI(&commonNaN);
    } else {
        sign = signExtF80UI64(uiA64);
        frac128 = softfloat_shortShiftLeft128(0, frac, 49);
        uiZ.v64 = packToF128UI64(sign, exp, frac128.v64);
        uiZ.v0  = frac128.v0;
    }
    return uiZ;
}

/*============================================================================

This C source file is part of the SoftFloat IEEE Floating-Point Arithmetic
Package, Release 3e, by John R. Hauser.

Copyright 2011, 2012, 2013, 2014, 2015, 2016 The Regents of the University of
California.  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

 1. Redistributions of source code must retain the above copyright notice,
    this list of conditions, and the following disclaimer.

 2. Redistributions in binary form must reproduce the above copyright notice,
    this list of conditions, and the following disclaimer in the documentation
    and/or other materials provided with the distribution.

 3. Neither the name of the University nor the names of its contributors may
    be used to endorse or promote products derived from this software without
    specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE REGENTS AND CONTRIBUTORS "AS IS", AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE, ARE
DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

=============================================================================*/


inline float128_t i32_to_f128(int32_t a)
{
    uint64_t uiZ64;
    bool sign;
    uint32_t absA;
    int8_t shiftDist;
    float128_t z;

    uiZ64 = 0;
    if (a) {
        sign = (a < 0);
        absA = sign ? -(uint32_t) a : (uint32_t) a;
        shiftDist = softfloat_countLeadingZeros32(absA) + 17;
        uiZ64 = packToF128UI64(sign, 0x402E - shiftDist, (uint64_t) absA<<shiftDist);
    }
    z.v64 = uiZ64;
    z.v0  = 0;
    return z;
}

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b, written for Bochs (x86 achitecture simulator)
floating point emulation.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

/*============================================================================
 * Adapted for Bochs (x86 achitecture simulator) by
 *            Stanislav Shwartsman [sshwarts at sourceforge net]
 * ==========================================================================*/

#ifndef _SOFTFLOAT_HELPERS_H_
#define _SOFTFLOAT_HELPERS_H_



/*----------------------------------------------------------------------------
| Multiplies the 128-bit value formed by concatenating `a0' and `a1' by
| `b' to obtain a 192-bit product.  The product is broken into three 64-bit
| pieces which are stored at the locations pointed to by `z0Ptr', `z1Ptr', and
| `z2Ptr'.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE void mul128By64To192(Bit64u a64, Bit64u a0, Bit64u b, Bit64u *z0Ptr, Bit64u *z1Ptr, Bit64u *z2Ptr)
{
    Bit64u zPtr[4];

    softfloat_mul128To256M(a64, a0, 0, b, (uint64_t*) zPtr);


    *z0Ptr = zPtr[indexWord(4, 2)];
    *z1Ptr = zPtr[indexWord(4, 1)];
    *z2Ptr = zPtr[indexWord(4, 0)];
}

/*----------------------------------------------------------------------------
| Shifts the 128-bit value formed by concatenating `a0' and `a1' left by the
| number of bits given in `count'.  Any bits shifted off are lost.  The value
| of `count' must be less than 64.  The result is broken into two 64-bit
| pieces which are stored at the locations pointed to by `z0Ptr' and `z1Ptr'.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE void shortShift128Left(Bit64u a0, Bit64u a1, int count, Bit64u *z0Ptr, Bit64u *z1Ptr)
{
    *z1Ptr = a1<<count;
    *z0Ptr = (count == 0) ? a0 : (a0<<count) | (a1>>((-count) & 63));
}

/*----------------------------------------------------------------------------
| Shifts the 128-bit value formed by concatenating `a0' and `a1' right by the
| number of bits given in `count'.  Any bits shifted off are lost.  The value
| of `count' must be less than 64. The result is broken into two 64-bit pieces
| which are stored at the locations pointed to by `z0Ptr' and `z1Ptr'.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE void shortShift128Right(Bit64u a0, Bit64u a1, int count, Bit64u *z0Ptr, Bit64u *z1Ptr)
{
    Bit64u z0 = a0, z1 = a1;
    int negCount = (-count) & 63;

    if (count != 0) {
        z1 = (a0<<negCount) | (a1>>count);
        z0 = a0>>count;
    }
    *z1Ptr = z1;
    *z0Ptr = z0;
}

/*----------------------------------------------------------------------------
| Returns an approximation to the 64-bit integer quotient obtained by dividing
| `b' into the 128-bit value formed by concatenating `a0' and `a1'.  The
| divisor `b' must be at least 2^63.  If q is the exact quotient truncated
| toward zero, the approximation returned lies between q and q + 2 inclusive.
| If the exact quotient q is larger than 64 bits, the maximum positive 64-bit
| unsigned integer is returned.
*----------------------------------------------------------------------------*/

#ifdef USE_estimateDiv128To64
inline Bit64u estimateDiv128To64(Bit64u a0, Bit64u a1, Bit64u b)
{
    uint128 term, rem;
    Bit64u b0, b1;
    Bit64u z;
    if (b <= a0) return BX_CONST64(0xFFFFFFFFFFFFFFFF);
    b0 = b>>32;
    z = (b0<<32 <= a0) ? BX_CONST64(0xFFFFFFFF00000000) : (a0 / b0)<<32;
    term = softfloat_mul64To128(b, z);
    rem = softfloat_sub128(a0, a1, term.v64, term.v0);
    while (((int64_t) rem.v64) < 0) {
        z -= UINT64_C(0x100000000);
        b1 = b<<32;
        rem = softfloat_add128(rem.v64, rem.v0, b0, b1);
    }
    rem.v64 = (rem.v64<<32) | (rem.v0>>32);
    z |= (b0<<32 <= rem.v64) ? 0xFFFFFFFF : rem.v64 / b0;
    return z;
}
#endif

/*----------------------------------------------------------------------------
| Adds the 192-bit value formed by concatenating `a0', `a1', and `a2' to the
| 192-bit value formed by concatenating `b0', `b1', and `b2'.  Addition is
| modulo 2^192, so any carry out is lost.  The result is broken into three
| 64-bit pieces which are stored at the locations pointed to by `z0Ptr',
| `z1Ptr', and `z2Ptr'.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE void add192(Bit64u a0, Bit64u a1, Bit64u a2, Bit64u b0, Bit64u b1, Bit64u b2, Bit64u *z0Ptr, Bit64u *z1Ptr, Bit64u *z2Ptr)
{
    Bit64u z0, z1, z2;
    unsigned carry0, carry1;

    z2 = a2 + b2;
    carry1 = (z2 < a2);
    z1 = a1 + b1;
    carry0 = (z1 < a1);
    z0 = a0 + b0;
    z1 += carry1;
    z0 += (z1 < carry1);
    z0 += carry0;
    *z2Ptr = z2;
    *z1Ptr = z1;
    *z0Ptr = z0;
}

/*----------------------------------------------------------------------------
| Subtracts the 128-bit value formed by concatenating `b0' and `b1' from the
| 128-bit value formed by concatenating `a0' and `a1'.  Subtraction is modulo
| 2^128, so any borrow out (carry out) is lost.  The result is broken into two
| 64-bit pieces which are stored at the locations pointed to by `z0Ptr' and
| `z1Ptr'.
*----------------------------------------------------------------------------*/

BX_CPP_INLINE void sub128(Bit64u a0, Bit64u a1, Bit64u b0, Bit64u b1, Bit64u *z0Ptr, Bit64u *z1Ptr)
{
    *z1Ptr = a1 - b1;
    *z0Ptr = a0 - b0 - (a1 < b1);
}

#endif

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b, written for Bochs (x86 achitecture simulator)
floating point emulation.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

/*============================================================================
 * Written for Bochs (x86 achitecture simulator) by
 *            Stanislav Shwartsman [sshwarts at sourceforge net]
 * ==========================================================================*/

#define USE_estimateDiv128To64


/* executes single exponent reduction cycle */
inline Bit64u remainder_kernel(Bit64u aSig0, Bit64u bSig, int expDiff, Bit64u *zSig0, Bit64u *zSig1)
{
    uint128 term, z;
    Bit64u aSig1 = 0;
    shortShift128Left(aSig1, aSig0, expDiff, &aSig1, &aSig0);
    Bit64u q = estimateDiv128To64(aSig1, aSig0, bSig);
    term = softfloat_mul64To128(bSig, q);
    z = softfloat_sub128(aSig1, aSig0, term.v64, term.v0);
    while ((int64_t) z.v64 < 0) {
        --q;
        z = softfloat_add128(z.v64, z.v0, 0, bSig);
    }
    *zSig0 = z.v0;
    *zSig1 = z.v64;
    return q;
}

inline int do_fprem(floatx80 a, floatx80 b, floatx80 &r, Bit64u &q, int rounding_mode, struct softfloat_status_t *status)
{
    Bit32s aExp, bExp, zExp, expDiff;
    Bit64u aSig0, aSig1 = 0, bSig;
    int aSign;
    struct exp32_sig64 normExpSig;
    uint128 term;

    q = 0;

    // handle unsupported extended double-precision floating encodings
    if (extF80_isUnsupported(a) || extF80_isUnsupported(b)) {
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        r = floatx80_default_nan;
        return -1;
    }

    aSig0 = extF80_fraction(a);
    aExp = extF80_exp(a);
    aSign = extF80_sign(a);
    bSig = extF80_fraction(b);
    bExp = extF80_exp(b);

    if (aExp == 0x7FFF) {
        if ((aSig0<<1) || ((bExp == 0x7FFF) && (bSig<<1))) {
            r = softfloat_propagateNaNExtF80UI(a.signExp, a.signif, b.signExp, b.signif, status);
            return -1;
        }
        softfloat_raiseFlags(status, softfloat_flag_invalid);
        r = floatx80_default_nan;
        return -1;
    }
    if (bExp == 0x7FFF) {
        if (bSig << 1) {
            r = softfloat_propagateNaNExtF80UI(a.signExp, a.signif, b.signExp, b.signif, status);
            return -1;
        }
        if (! aExp && aSig0) {
            softfloat_raiseFlags(status, softfloat_flag_denormal);
            normExpSig = softfloat_normSubnormalExtF80Sig(aSig0);
            aExp = normExpSig.exp + 1;
            aSig0 = normExpSig.sig;
            r = (a.signif & BX_CONST64(0x8000000000000000)) ? packToExtF80(aSign, aExp, aSig0) : a;
            return 0;
        }
        r = a;
        return 0;

    }
    if (! bExp) {
        if (! bSig) {
            softfloat_raiseFlags(status, softfloat_flag_invalid);
            r = floatx80_default_nan;
            return -1;
        }
        softfloat_raiseFlags(status, softfloat_flag_denormal);
        normExpSig = softfloat_normSubnormalExtF80Sig(bSig);
        bExp = normExpSig.exp + 1;
        bSig = normExpSig.sig;
    }
    if (! aExp) {
        if (! aSig0) {
            r = a;
            return 0;
        }
        softfloat_raiseFlags(status, softfloat_flag_denormal);
        normExpSig = softfloat_normSubnormalExtF80Sig(aSig0);
        aExp = normExpSig.exp + 1;
        aSig0 = normExpSig.sig;
    }

    expDiff = aExp - bExp;
    int overflow = 0;

    if (expDiff >= 64) {
        int n = (expDiff & 0x1f) | 0x20;
        remainder_kernel(aSig0, bSig, n, &aSig0, &aSig1);
        zExp = aExp - n;
        overflow = 1;
    }
    else {
        zExp = bExp;

        if (expDiff < 0) {
            if (expDiff < -1) {
               r = (a.signif & BX_CONST64(0x8000000000000000)) ? packToExtF80(aSign, aExp, aSig0) : a;
               return 0;
            }
            shortShift128Right(aSig0, 0, 1, &aSig0, &aSig1);
            expDiff = 0;
        }

        if (expDiff > 0) {
            q = remainder_kernel(aSig0, bSig, expDiff, &aSig0, &aSig1);
        }
        else {
            if (bSig <= aSig0) {
               aSig0 -= bSig;
               q = 1;
            }
        }

        if (rounding_mode == softfloat_round_near_even) {
            Bit64u term0, term1;
            shortShift128Right(bSig, 0, 1, &term0, &term1);

            if (! softfloat_lt128(aSig0, aSig1, term0, term1)) {
                int lt = softfloat_lt128(term0, term1, aSig0, aSig1);
                int eq = softfloat_eq128(aSig0, aSig1, term0, term1);

                if ((eq && (q & 1)) || lt) {
                    aSign = !aSign;
                    ++q;
                }
                if (lt) {
                    term = softfloat_sub128(bSig, 0, aSig0, aSig1);
                    aSig0 = term.v64;
                    aSig1 = term.v0;
                }
            }
        }
    }

    r = softfloat_normRoundPackToExtF80(aSign, zExp, aSig0, aSig1, 80, status);
    return overflow;
}

/*----------------------------------------------------------------------------
| Returns the remainder of the extended double-precision floating-point value
| `a' with respect to the corresponding value `b'.  The operation is performed
| according to the IEC/IEEE Standard for Binary Floating-Point Arithmetic.
*----------------------------------------------------------------------------*/

inline int floatx80_ieee754_remainder(floatx80 a, floatx80 b, floatx80 &r, Bit64u &q, struct softfloat_status_t *status)
{
    return do_fprem(a, b, r, q, softfloat_round_near_even, status);
}

/*----------------------------------------------------------------------------
| Returns the remainder of the extended double-precision floating-point value
| `a' with  respect to  the corresponding value `b'. Unlike previous function
| the  function  does not compute  the remainder  specified  in  the IEC/IEEE
| Standard  for Binary  Floating-Point  Arithmetic.  This  function  operates
| differently  from the  previous  function in  the way  that it  rounds  the
| quotient of 'a' divided by 'b' to an integer.
*----------------------------------------------------------------------------*/

inline int floatx80_remainder(floatx80 a, floatx80 b, floatx80 &r, Bit64u &q, struct softfloat_status_t *status)
{
    return do_fprem(a, b, r, q, softfloat_round_to_zero, status);
}

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 3e, written for Bochs (x86 achitecture simulator)
floating point emulation.

Internal extended-precision arithmetic primitives for the x87 transcendental
instructions (F2XM1, FYL2X/FYL2XP1, FPATAN, FSIN/FCOS/FSINCOS/FPTAN).
----------------------------------------------------------------------------
Historically the x87 evaluates the elementary functions in a wider-than-80-bit
internal format and every step of the polynomial / table evaluation rounds to a
fixed narrow width - not to the programmed FPU precision.  To reproduce the exact
last bit of the hardware result we must model those exact intermediate roundings.
Two internal widths are used:

  "_67_chop"  : the value is kept to a ~67-bit significand and TRUNCATED toward
                zero - f128_*(.., minMag, 83) hits the narrow-precision clamp in
                softfloat_roundPackToF128.
  "_64_ne"    : the value is delivered rounded to a 64-bit (extF80) significand,
                round-to-nearest-even, independent of the programmed mode.  The
                wide operation is rounded to 113 bits and then re-rounded to 64
                (f128_round) - the same wide-then-destination double rounding the
                hardware's internal format performs.

Multiplication is asymmetric: the left operand contributes the full ~67-bit
significand, but only the top 64 bits of the right operand enter the multiplier -
so  mul(x,y)  is NOT  mul(y,x).  'f128_mul_e67' / 'f128_mul_64_ne' make that
right-operand truncation explicit; 'f128_mul_67_chop' relies on its right operand
already being <= 64 significant bits.
=============================================================================*/


#define F128_WIDE_PRECISION  83   /* -> 67-bit significand (the wide internal format) */

// Round a float128_t to a 64-bit (extF80) significand using 'mode', regardless
// of the rounding mode currently programmed in 'status'.
inline float128_t f128_round_to_64(float128_t v, uint8_t mode, struct softfloat_status_t *status)
{
    return f128_round(v, 80, mode, status);
}

// multiply, result truncated to a ~67-bit significand.  Assumes 'b' already
// carries <= 64 significant bits (true for every call site: 'b' is a constant,
// a prior _64_ne result, or a value with only the top bits populated).
inline float128_t f128_mul_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    return f128_mul(a, b, softfloat_round_minMag, F128_WIDE_PRECISION, status);
}

// multiply, result truncated to ~67 bits, with the right operand first reduced
// (toward zero) to a 64-bit significand - used where 'b' may be wider than 64
// bits (e.g. r*r, s*s in the sin/cos polynomial).
inline float128_t f128_mul_e67(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    float128_t bt = f128_round_to_64(b, softfloat_round_minMag, status);
    return f128_mul_67_chop(a, bt, status);
}

// add / subtract, result truncated to a ~67-bit significand.
inline float128_t f128_add_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    return f128_add(a, b, softfloat_round_minMag, F128_WIDE_PRECISION, status);
}

// divide, result truncated to a ~67-bit significand.
inline float128_t f128_div_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    return f128_div(a, b, softfloat_round_minMag, F128_WIDE_PRECISION, status);
}

// add, result rounded to a 64-bit significand, nearest-even.  This is what every
// polynomial Horner step uses.
inline float128_t f128_add_64_ne(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    float128_t sum = f128_add(a, b, softfloat_round_near_even, status);
    return f128_round_to_64(sum, softfloat_round_near_even, status);
}

// divide, result rounded to a 64-bit significand, nearest-even.
inline float128_t f128_div_64_ne(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    float128_t quotient = f128_div(a, b, softfloat_round_near_even, status);
    return f128_round_to_64(quotient, softfloat_round_near_even, status);
}

// multiply with only the top 64 bits of the right operand entering the
// multiplier, result rounded to a 64-bit significand, nearest-even.  Overloaded
// on the right operand: pass it as extFloat80_t when it originates as one (no
// widen-then-narrow), or as float128_t (truncated here toward zero to 64 bits).
inline float128_t f128_mul_64_ne(float128_t a, extFloat80_t b, struct softfloat_status_t *status)
{
    float128_t product = f128_mul_by_extF80(a, b, softfloat_round_near_even, status);
    return f128_round_to_64(product, softfloat_round_near_even, status);
}

// multiply, result rounded to a 64-bit significand, nearest-even
inline float128_t f128_mul_64_ne(float128_t a, float128_t b, struct softfloat_status_t *status)
{
    extFloat80_t b64 = f128_to_extF80(b, softfloat_round_minMag, status);
    return f128_mul_64_ne(a, b64, status);
}

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b, written for Bochs (x86 achitecture simulator)
floating point emulation.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

/*
 * fpatan.cc -- emulation of the Intel x87 FPATAN instruction  (atan2(y, x))
 * =======================================================================
 * y = ST(1), x = ST(0).  Table-driven arc tangent:
 *
 *  1. REDUCTION.  Let u = max(|x|,|y|), v = min, remembering whether they were
 *     swapped.  Form the integer quotient k and IEEE remainder r of  32*v  by
 *     u  (so  32v = k*u + r,  |r| <= u/2,  k in 0..32).
 *
 *  2. APPROXIMATION of arctan(v/u):
 *       k >= 2 : arctan(v/u) = arctan(k/32) + arctan(z),  where
 *                z = r / (32u + k*v)  is small.  arctan(k/32) comes from a
 *                33-entry table; arctan(z) from a short odd polynomial.
 *       k <= 1 : arctan(v/u) directly from a longer odd polynomial in v/u.
 *
 *  3. RECONSTRUCTION.  atan2 is assembled from arctan(v/u), the swap flag and
 *     the signs of x and y: the answer is  s*w  (no swap, x>0), or one of
 *     +-pi/2 +- w  /  +-pi +- w  otherwise.
 *
 * The break-point reduction runs in a rescaled fixed-point domain (the larger
 * operand normalised to [1,2)) so nothing overflows the float128_t exponent
 * range.  Every intermediate rounds to the x87 internal extended-precision
 * widths (f128_67.cc helpers); only the closing add is rounded to the
 * destination honouring the FPU mode, and it alone sets SW.C1.
 */

#define FLOAT128


extern float128_t f128_mul_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_add_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_div_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_add_64_ne (float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_mul_64_ne (float128_t a, float128_t b, struct softfloat_status_t *status);

#define FPATAN_SIGNBIT BX_CONST64(0x8000000000000000)

//////////////////////////////
// 3PI/4 constant
//////////////////////////////

#define FLOATX80_3PI4_EXP (0x4000)

// 128-bit 3PI/4 fraction
#ifdef BETTER_THAN_PENTIUM
#define FLOAT_3PI4_HI (BX_CONST64(0x96cbe3f9990e91a7))
#define FLOAT_3PI4_LO (BX_CONST64(0x9394c9e8a0a5159c))
#else
#define FLOAT_3PI4_HI (BX_CONST64(0x96cbe3f9990e91a7))
#define FLOAT_3PI4_LO (BX_CONST64(0x9000000000000000))
#endif

inline const floatx80 floatx80_pi = packFloatx80(0, 0x4000, BX_CONST64(0xc90fdaa22168c235));

inline const float128_t float128_zero  = packFloat128(0, 0);

inline const float128_t fpatan_pi    = packFloat128(FPATAN_PI_HI,    FPATAN_PI_LO);
inline const float128_t fpatan_piby2 = packFloat128(FPATAN_PIBY2_HI, FPATAN_PIBY2_LO);

inline const float128_t fpatan_A1 = packFloat128(FPATAN_A1_HI, FPATAN_A1_LO);
inline const float128_t fpatan_A2 = packFloat128(FPATAN_A2_HI, FPATAN_A2_LO);
inline const float128_t fpatan_A3 = packFloat128(FPATAN_A3_HI, FPATAN_A3_LO);
inline const float128_t fpatan_A4 = packFloat128(FPATAN_A4_HI, FPATAN_A4_LO);
inline const float128_t fpatan_B1 = packFloat128(FPATAN_B1_HI, FPATAN_B1_LO);
inline const float128_t fpatan_B2 = packFloat128(FPATAN_B2_HI, FPATAN_B2_LO);
inline const float128_t fpatan_B3 = packFloat128(FPATAN_B3_HI, FPATAN_B3_LO);
inline const float128_t fpatan_B4 = packFloat128(FPATAN_B4_HI, FPATAN_B4_LO);
inline const float128_t fpatan_B5 = packFloat128(FPATAN_B5_HI, FPATAN_B5_LO);
inline const float128_t fpatan_B6 = packFloat128(FPATAN_B6_HI, FPATAN_B6_LO);

inline float128_t fpatan_atan_tab(unsigned k)
{
    return packFloat128(fpatan_atan_hi[k], fpatan_atan_lo[k]);
}

// closing step: result = (a +) f + g, rounded once to the destination with the
// FPU mode.  C1 reflects only that final rounding, so the round-up state left by
// the earlier intermediate roundings is discarded first.
//   sx = sign(x), sy = sign(y), sflag = 1 when |x|,|y| were swapped
inline floatx80 fpatan_finish(float128_t f, float128_t g, int sflag, int sx, int sy, softfloat_status_t &status)
{
    float128_t val;

    if (! sx && ! sflag) {
        val = f128_add(f, g, softfloat_round_odd, &status); /* add_e(f, g) */
    }
    else {
        float128_t a = sflag ? fpatan_piby2 : fpatan_pi;   /* (-1)^sy * (pi/2 or pi) */
        if (sy) a.v64 ^= FPATAN_SIGNBIT;
        float128_t fg = f128_add_67_chop(f, g, &status);
        val = f128_add(a, fg, softfloat_round_odd, &status); /* add_e(a, f+g) */
    }

    softfloat_clearRoundingUp(&status);
    return f128_to_extF80(val, &status);
}

// =================================================
// FPATAN                  Compute arctan(y/x)
// =================================================

inline floatx80 fpatan(floatx80 a, floatx80 b, softfloat_status_t &status)
{
    // handle unsupported extended double-precision floating encodings
    if (extF80_isUnsupported(a) || extF80_isUnsupported(b)) {
        softfloat_raiseFlags(&status, softfloat_flag_invalid);
        return floatx80_default_nan;
    }

    Bit64u aSig = extF80_fraction(a);
    Bit32s aExp = extF80_exp(a);
    int aSign = extF80_sign(a);
    Bit64u bSig = extF80_fraction(b);
    Bit32s bExp = extF80_exp(b);
    int bSign = extF80_sign(b);

    if (bExp == 0x7FFF)
    {
        if (bSig<<1)
            return softfloat_propagateNaNExtF80UI(a.signExp, aSig, b.signExp, bSig, &status);

        if (aExp == 0x7FFF) {
            if (aSig<<1)
                return softfloat_propagateNaNExtF80UI(a.signExp, aSig, b.signExp, bSig, &status);

            if (aSign)     /* return 3PI/4 */
                return softfloat_roundPackToExtF80(bSign, FLOATX80_3PI4_EXP, FLOAT_3PI4_HI, FLOAT_3PI4_LO, 80, &status);
            else           /* return  PI/4 */
                return softfloat_roundPackToExtF80(bSign, FLOATX80_PI4_EXP, FLOAT_PI_HI, FLOAT_PI_LO, 80, &status);
        }

        if (aSig && ! aExp)
            softfloat_raiseFlags(&status, softfloat_flag_denormal);

        /* return PI/2 */
        return softfloat_roundPackToExtF80(bSign, FLOATX80_PI2_EXP, FLOAT_PI_HI, FLOAT_PI_LO, 80, &status);
    }
    if (aExp == 0x7FFF)
    {
        if (aSig<<1)
            return softfloat_propagateNaNExtF80UI(a.signExp, aSig, b.signExp, bSig, &status);

        if (bSig && ! bExp)
            softfloat_raiseFlags(&status, softfloat_flag_denormal);

return_PI_or_ZERO:

        if (aSign)   /* return PI */
            return softfloat_roundPackToExtF80(bSign, FLOATX80_PI_EXP, FLOAT_PI_HI, FLOAT_PI_LO, 80, &status);
        else         /* return  0 */
            return packToExtF80(bSign, 0, 0);
    }
    if (! bExp)
    {
        if (! bSig) {
             if (aSig && ! aExp) softfloat_raiseFlags(&status, softfloat_flag_denormal);
             goto return_PI_or_ZERO;
        }

        softfloat_raiseFlags(&status, softfloat_flag_denormal);
        struct exp32_sig64 normExpSig = softfloat_normSubnormalExtF80Sig(bSig);
        bExp = normExpSig.exp + 1;
        bSig = normExpSig.sig;
    }
    if (! aExp)
    {
        if (! aSig)   /* return PI/2 */
            return softfloat_roundPackToExtF80(bSign, FLOATX80_PI2_EXP, FLOAT_PI_HI, FLOAT_PI_LO, 80, &status);

        softfloat_raiseFlags(&status, softfloat_flag_denormal);
        struct exp32_sig64 normExpSig = softfloat_normSubnormalExtF80Sig(aSig);
        aExp = normExpSig.exp + 1;
        aSig = normExpSig.sig;
    }

    softfloat_raiseFlags(&status, softfloat_flag_inexact);

    /* ***** P5/P6 table-driven arc tangent ***** */
    /*   x = ST(0) = 'a' (denominator),  y = ST(1) = 'b' (numerator)          */

    int sx = aSign;
    int sy = bSign;
    int sz = sx ^ sy;
    int sflag = 0;

    /* aExp / bExp are biased and may be <= 0 after a denormal was normalized, so
       keep the exponents as plain ints and never repack them verbatim.
       Pick the larger magnitude as (uExp,uSig), the smaller as (vExp,vSig). */
    Bit32s uExp = aExp, vExp = bExp;
    Bit64u uSig = aSig, vSig = bSig;
    if (aExp < bExp || (aExp == bExp && aSig < bSig)) {
        uExp = bExp; uSig = bSig;
        vExp = aExp; vSig = aSig;
        sflag = 1;
        sz ^= 1;
    }

    /* Rescale the larger operand into [1,2) (biased exp 0x3FFF) and the smaller
       by the same shift.  The approximation depends only on the ratio v/u, so
       this is exact and keeps every value inside the float128_t exponent range. */
    Bit32s vBias = 0x3FFF + (vExp - uExp);   /* biased exp of the smaller after rescale */

    float128_t f, g;

    if (vBias < 1 && ! sx && ! sflag)
    {
        /* |y/x| below 2^-16382 and no pi term : arctan(y/x) == y/x, a genuine
           tiny value that underflows the destination.  y/x is below the float128
           exponent range, so divide the [1,2) mantissas (both operands were
           normalised above; V with vBias <= 0 could not be packed) and carry the
           exponent difference to the single closing round. */
        softfloat_clearRoundingUp(&status);
        float128_t q = f128_div_67_chop(
            extF80_to_f128(packToExtF80(sy, 0x3FFF, bSig), &status),
            extF80_to_f128(packToExtF80(0,  0x3FFF, aSig), &status), &status);
        return f128_to_extF80(q, bExp - aExp, softfloat_getRoundingMode(&status), &status);
    }

    if (vBias < 1)
    {
        /* |y/x| is below 2^-16382 : arctan(v/u) == v/u to well beyond 64 bits.
           The result is dominated by +-pi or +-pi/2 ; the arctan term vanishes. */
        f = float128_zero;
        g = float128_zero;
    }
    else
    {
        extFloat80_t U   = packToExtF80(0, (uint16_t) 0x3FFF,      uSig);
        extFloat80_t V   = packToExtF80(0, (uint16_t) vBias,       vSig);
        extFloat80_t V32 = packToExtF80(0, (uint16_t)(vBias + 5),  vSig);   /* 32*v */

        /* truncated remainder: 32v = k*u + r0 with 0 <= r0 < u, k = floor(32v/u).
           The remainder step is exact, so it must not leak exception flags. */
        unsigned savedFlags = status.softfloat_exceptionFlags;
        floatx80 r80;
        Bit64u k = 0;
        floatx80_remainder(V32, U, r80, k, &status);

        float128_t u128 = extF80_to_f128(U, &status);
        float128_t r128 = extF80_to_f128(r80, &status);

        /* fold to |r| <= u/2 : if r0 > u/2 then r := r0 - u, k := k + 1 */
        float128_t uHalf = u128;
        uHalf.v64 -= (BX_CONST64(1) << 48);
        if (r128.v64 > uHalf.v64 || (r128.v64 == uHalf.v64 && r128.v0 > uHalf.v0)) {
            r128 = f128_sub(r128, u128, &status);
            k++;
        }
        status.softfloat_exceptionFlags = savedFlags;

        if (k > 32) k = 32;

        float128_t v128 = extF80_to_f128(V, &status);

        if (k > 1)
        {
            /* Step 3.1 : table lookup + low order polynomial (32v/u >= 2) */
            float128_t u1 = u128;
            u1.v64 += (BX_CONST64(5) << 48);                          /* u1 = u * 32   */
            float128_t v1 = f128_mul_67_chop(v128, i32_to_f128((int) k), &status);
            float128_t s  = f128_add_67_chop(u1, v1, &status);        /* s = u1 + v1   */
            float128_t z  = f128_div_67_chop(r128, s, &status);       /* z = r / s     */
            float128_t c  = f128_mul_64_ne(z, z, &status);            /* c = z*z       */
            float128_t h  = f128_mul_67_chop(c, c, &status);          /* h = c*c       */
            if (sz) z.v64 ^= FPATAN_SIGNBIT;                          /* z := (-1)^sz z */
            float128_t t  = f128_mul_67_chop(z, c, &status);          /* t = z*c       */

            float128_t p = f128_mul_67_chop(h, fpatan_A3, &status);
            p = f128_add_67_chop(fpatan_A1, p, &status);              /* p = A1 + h*A3 */

            float128_t q = f128_mul_67_chop(h, fpatan_A4, &status);
            q = f128_add_64_ne(fpatan_A2, q, &status);
            q = f128_mul_67_chop(c, q, &status);                      /* q = c*(A2 + h*A4) */

            f = fpatan_atan_tab((unsigned) k);                        /* arctan(k/32)  */
            if (sz) f.v64 ^= FPATAN_SIGNBIT;

            float128_t pq = f128_add_64_ne(p, q, &status);
            g = f128_mul_67_chop(t, pq, &status);
            g = f128_add_67_chop(z, g, &status);                      /* g = z + t*(p+q) */
        }
        else
        {
            /* Step 3.2 : high order polynomial in z = v/u  (32v/u < 2) */
            float128_t z = f128_div_67_chop(v128, u128, &status);
            if (sz) z.v64 ^= FPATAN_SIGNBIT;

            if (((z.v64 >> 48) & 0x7FFF) < (Bit32u)(0x3FFF - 40)) {
                /* |z| < 2^-40 */
                f = z;
                g = float128_zero;
            }
            else {
                float128_t c = f128_mul_64_ne(z, z, &status);         /* c = z*z */
                float128_t h = f128_mul_67_chop(c, c, &status);       /* h = c*c */
                float128_t t = f128_mul_67_chop(z, c, &status);       /* t = z*c */

                float128_t p = f128_mul_67_chop(h, fpatan_B5, &status);
                p = f128_add_64_ne(p, fpatan_B3, &status);
                p = f128_mul_67_chop(h, p, &status);
                p = f128_add_67_chop(p, fpatan_B1, &status);          /* p = B1 + h*(B3 + h*B5) */

                float128_t q = f128_mul_67_chop(h, fpatan_B6, &status);
                q = f128_add_64_ne(q, fpatan_B4, &status);
                q = f128_mul_67_chop(h, q, &status);
                q = f128_add_67_chop(q, fpatan_B2, &status);
                q = f128_mul_67_chop(q, c, &status);                  /* q = (B2 + h*(B4 + h*B6))*c */

                f = z;
                float128_t pq = f128_add_64_ne(p, q, &status);
                g = f128_mul_67_chop(t, pq, &status);                 /* g = t*(p+q) */
            }
        }
    }

    return fpatan_finish(f, g, sflag, sx, sy, status);
}

/* Table-driven sin/cos constants for FSIN/FCOS/FSINCOS/FPTAN (float128_t encoding).  Generated - do not edit by hand. */
#ifndef BX_FSINCOS_CONSTANTS_H
#define BX_FSINCOS_CONSTANTS_H

#define FSINCOS_A1_HI BX_CONST64(0xBFFC555555555555)
#define FSINCOS_A1_LO BX_CONST64(0x5555400000000000)
#define FSINCOS_A2_HI BX_CONST64(0x3FF8111111111111)
#define FSINCOS_A2_LO BX_CONST64(0x0F8D400000000000)
#define FSINCOS_A3_HI BX_CONST64(0xBFF2A01A01A019DC)
#define FSINCOS_A3_LO BX_CONST64(0xF1DD000000000000)
#define FSINCOS_A4_HI BX_CONST64(0x3FEC71DE3A53D425)
#define FSINCOS_A4_LO BX_CONST64(0x5B5C000000000000)
#define FSINCOS_A5_HI BX_CONST64(0xBFE5AE64448BBE81)
#define FSINCOS_A5_LO BX_CONST64(0x4CBC000000000000)
#define FSINCOS_A6_HI BX_CONST64(0x3FDE60C0FC098535)
#define FSINCOS_A6_LO BX_CONST64(0x7936000000000000)
#define FSINCOS_B1_HI BX_CONST64(0xBFFDFFFFFFFFFFFF)
#define FSINCOS_B1_LO BX_CONST64(0xFFFF800000000000)
#define FSINCOS_B2_HI BX_CONST64(0x3FFA555555555555)
#define FSINCOS_B2_LO BX_CONST64(0x509DC00000000000)
#define FSINCOS_B3_HI BX_CONST64(0xBFF56C16C16C1686)
#define FSINCOS_B3_LO BX_CONST64(0x286E800000000000)
#define FSINCOS_B4_HI BX_CONST64(0x3FEFA01A019D6D56)
#define FSINCOS_B4_LO BX_CONST64(0x7CB3C00000000000)
#define FSINCOS_B5_HI BX_CONST64(0xBFE927E4EBD87D4D)
#define FSINCOS_B5_LO BX_CONST64(0x24C0000000000000)
#define FSINCOS_B6_HI BX_CONST64(0x3FE21E93C920D453)
#define FSINCOS_B6_LO BX_CONST64(0x06BE000000000000)
#define FSINCOS_U1_HI BX_CONST64(0xBFFC555555555555)
#define FSINCOS_U1_LO BX_CONST64(0x5511400000000000)
#define FSINCOS_U2_HI BX_CONST64(0x3FF81111111110E8)
#define FSINCOS_U2_LO BX_CONST64(0xFF6D800000000000)
#define FSINCOS_U3_HI BX_CONST64(0xBFF2A01A0182C811)
#define FSINCOS_U3_LO BX_CONST64(0x3A6B800000000000)
#define FSINCOS_U4_HI BX_CONST64(0x3FEC71D5C5B983CC)
#define FSINCOS_U4_LO BX_CONST64(0x8490000000000000)
#define FSINCOS_V1_HI BX_CONST64(0xBFFDFFFFFFFFFFFF)
#define FSINCOS_V1_LO BX_CONST64(0xFE8A000000000000)
#define FSINCOS_V2_HI BX_CONST64(0x3FFA5555555554E7)
#define FSINCOS_V2_LO BX_CONST64(0x3EB9800000000000)
#define FSINCOS_V3_HI BX_CONST64(0xBFF56C16C143CC6C)
#define FSINCOS_V3_LO BX_CONST64(0xB9C4C00000000000)
#define FSINCOS_V4_HI BX_CONST64(0x3FEFA00E62355B8E)
#define FSINCOS_V4_LO BX_CONST64(0xFFC4000000000000)

inline const Bit64u fsincos_sin_c_hi[8] = {
    BX_CONST64(0x3FFE110D0C4B69C3), BX_CONST64(0x3FFE44EB381CF386), BX_CONST64(0x3FFE73B7680DEA57), BX_CONST64(0x3FFE9CB6A9BBCE64),
    BX_CONST64(0x3FFD1C37D64C6B87), BX_CONST64(0x3FFD591BC9FA2F59), BX_CONST64(0x3FFD94A6BE9F546C), BX_CONST64(0x3FFDCE9D2E3D4A51),
};
inline const Bit64u fsincos_sin_c_lo[8] = {
    BX_CONST64(0xB764800000000000), BX_CONST64(0xAB04C00000000000), BX_CONST64(0x7DBB800000000000), BX_CONST64(0xAD61800000000000),
    BX_CONST64(0x6518000000000000), BX_CONST64(0x72F9000000000000), BX_CONST64(0x4A58C00000000000), BX_CONST64(0xEDA0800000000000),
};
inline const Bit64u fsincos_cos_c_hi[8] = {
    BX_CONST64(0x3FFEB11D04162A4C), BX_CONST64(0x3FFE8BB105A5DC90), BX_CONST64(0x3FFE6018526F563D), BX_CONST64(0x3FFE2F011326420E),
    BX_CONST64(0x3FFEEBE214F76EFA), BX_CONST64(0x3FFEE20BF49ACD6C), BX_CONST64(0x3FFED653F073E403), BX_CONST64(0x3FFEC8C5BF8CE1A8),
};
inline const Bit64u fsincos_cos_c_lo[8] = {
    BX_CONST64(0x623BC00000000000), BX_CONST64(0x0619000000000000), BX_CONST64(0xF51B400000000000), BX_CONST64(0x431C800000000000),
    BX_CONST64(0x7BF4000000000000), BX_CONST64(0x0F4D000000000000), BX_CONST64(0xFA27800000000000), BX_CONST64(0x4356800000000000),
};

#endif

/*============================================================================
This source file is an extension to the SoftFloat IEC/IEEE Floating-point
Arithmetic Package, Release 2b, written for Bochs (x86 achitecture simulator)
floating point emulation.

THIS SOFTWARE IS DISTRIBUTED AS IS, FOR FREE.  Although reasonable effort has
been made to avoid it, THIS SOFTWARE MAY CONTAIN FAULTS THAT WILL AT TIMES
RESULT IN INCORRECT BEHAVIOR.  USE OF THIS SOFTWARE IS RESTRICTED TO PERSONS
AND ORGANIZATIONS WHO CAN AND WILL TAKE FULL RESPONSIBILITY FOR ALL LOSSES,
COSTS, OR OTHER PROBLEMS THEY INCUR DUE TO THE SOFTWARE, AND WHO FURTHERMORE
EFFECTIVELY INDEMNIFY JOHN HAUSER AND THE INTERNATIONAL COMPUTER SCIENCE
INSTITUTE (possibly via similar legal warning) AGAINST ALL LOSSES, COSTS, OR
OTHER PROBLEMS INCURRED BY THEIR CUSTOMERS AND CLIENTS DUE TO THE SOFTWARE.

Derivative works are acceptable, even for commercial purposes, so long as
(1) the source code for the derivative work includes prominent notice that
the work is derivative, and (2) the source code includes prominent notice with
these four paragraphs for those parts of this code that are retained.
=============================================================================*/

/*
 * fsincos.cc -- emulation of the Intel x87 FSIN, FCOS, FSINCOS and FPTAN
 * =========================================================================
 *
 * Shared shape of all four instructions
 * -------------------------------------
 *  1. ARGUMENT REDUCTION.  Compute  |x| = n*(pi/2) + r  with  |r| <= pi/4,
 *     where pi/2 is a fixed 66-bit approximation (the x87 has never used a
 *     wider one - hence the classic large-argument inaccuracy, which the
 *     hardware and this code share).  Only n mod 4 (mod 2 for FPTAN) is kept.
 *     'sincos_reduce' does this; see its own comment for the three cases
 *     (no reduction / one subtraction / bit-serial division for |x| >= 2)
 *     and the fold that brings |r| down to pi/4.
 *
 *  2. APPROXIMATION of sin(r) and/or cos(r):
 *       |r| >= 1/4 : table-driven.  Split r against one of 8 break points c
 *                    (c keeps the top 3 significand bits of |r|), so d = |r|-c
 *                    is tiny.  Take sin(c), cos(c) from a table and combine:
 *                        sin(c+d) = sin(c)(1 + (cos(d)-1)) + cos(c) sin(d)
 *                        cos(c+d) = cos(c)(1 + (cos(d)-1)) - sin(c) sin(d)
 *                    with sin(d), cos(d)-1 short polynomials in e = d*d.
 *       |r| < 1/4  : evaluate sin(r) / cos(r) from a direct polynomial in
 *                    s = r*r.
 *
 *  3. RECONSTRUCTION from n mod 4 and sign(x) - each quadrant maps the answer
 *     to +/- sin(r) or +/- cos(r) (FPTAN: to a ratio of the two).
 *
 * Every intermediate rounds to the x87 internal extended-precision widths
 * (f128_67.cc helpers); only the closing add - for FPTAN the closing divide -
 * is rounded to the destination honouring the FPU mode, and it alone sets SW.C1.
 *
 * IMPORTANT - FSIN/FCOS and FSINCOS are NOT the same computation
 * ------------------------------------------------------------------
 * Real hardware evaluates a standalone FSIN/FCOS with a different internal
 * routine than the sin/cos lanes of FSINCOS: different polynomial layout and a
 * different way of folding the head+tail before the final rounding.  On a real
 * CPU  FSIN(x) != FSINCOS(x).sin  for roughly 1 argument in 1500 (always by one
 * ulp), likewise FCOS vs FSINCOS.cos.  So the two must stay separate:
 *   FSIN / FCOS      -> sc_fsin_fcos()   (single result)
 *   FSINCOS          -> sc_fsincos()  (both, head+tail method)
 * Collapsing them onto one path would mismatch the hardware on those cases.
 * FPTAN uses its own third variant, fptan_sin_cos().
 */

#define FLOAT128



extern float128_t f128_mul_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_mul_e67   (float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_add_67_chop(float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_add_64_ne (float128_t a, float128_t b, struct softfloat_status_t *status);
extern float128_t f128_mul_64_ne (float128_t a, float128_t b, struct softfloat_status_t *status);

#define SC_SIGNBIT BX_CONST64(0x8000000000000000)

/* pi/2 approximation used for FSIN/FCOS/FSINCOS/FPTAN argument reduction */
#ifndef SC_PI2_HI
#define SC_PI2_HI FLOAT_PI_HI
#define SC_PI2_LO FLOAT_PI_LO
#endif

inline const floatx80 floatx80_one = packFloatx80(0, 0x3fff, BX_CONST64(0x8000000000000000));

inline const float128_t f128_one = packFloat128(BX_CONST64(0x3fff000000000000), 0);

inline const float128_t sc_A[6] = {
    packFloat128(FSINCOS_A1_HI, FSINCOS_A1_LO),
    packFloat128(FSINCOS_A2_HI, FSINCOS_A2_LO),
    packFloat128(FSINCOS_A3_HI, FSINCOS_A3_LO),
    packFloat128(FSINCOS_A4_HI, FSINCOS_A4_LO),
    packFloat128(FSINCOS_A5_HI, FSINCOS_A5_LO),
    packFloat128(FSINCOS_A6_HI, FSINCOS_A6_LO)
};
inline const float128_t sc_B[6] = {
    packFloat128(FSINCOS_B1_HI, FSINCOS_B1_LO),
    packFloat128(FSINCOS_B2_HI, FSINCOS_B2_LO),
    packFloat128(FSINCOS_B3_HI, FSINCOS_B3_LO),
    packFloat128(FSINCOS_B4_HI, FSINCOS_B4_LO),
    packFloat128(FSINCOS_B5_HI, FSINCOS_B5_LO),
    packFloat128(FSINCOS_B6_HI, FSINCOS_B6_LO)
};
inline const float128_t sc_U[4] = {
    packFloat128(FSINCOS_U1_HI, FSINCOS_U1_LO),
    packFloat128(FSINCOS_U2_HI, FSINCOS_U2_LO),
    packFloat128(FSINCOS_U3_HI, FSINCOS_U3_LO),
    packFloat128(FSINCOS_U4_HI, FSINCOS_U4_LO)
};
inline const float128_t sc_V[4] = {
    packFloat128(FSINCOS_V1_HI, FSINCOS_V1_LO),
    packFloat128(FSINCOS_V2_HI, FSINCOS_V2_LO),
    packFloat128(FSINCOS_V3_HI, FSINCOS_V3_LO),
    packFloat128(FSINCOS_V4_HI, FSINCOS_V4_LO)
};

inline float128_t sc_sin_c(int i) { return packFloat128(fsincos_sin_c_hi[i], fsincos_sin_c_lo[i]); }
inline float128_t sc_cos_c(int i) { return packFloat128(fsincos_cos_c_hi[i], fsincos_cos_c_lo[i]); }

static BX_CPP_INLINE float128_t f128_negate(float128_t v)
{
    v.v64 ^= SC_SIGNBIT;
    return v;
}
static BX_CPP_INLINE float128_t f128_setsign(float128_t v, int neg)
{
    v.v64 = (v.v64 & ~SC_SIGNBIT) | (neg ? SC_SIGNBIT : 0);
    return v;
}
static BX_CPP_INLINE float128_t f128_xorsign(float128_t v, int neg)
{
    if (neg) v.v64 ^= SC_SIGNBIT;
    return v;
}

/* -------------------------------------------------------------------------
 * Argument reduction:  |x| = n * (pi/2) + r,  |r| <= pi/4.
 *
 * pi/2 is SC_PI2_HI:SC_PI2_LO - a 128-bit fixed-point value in [1,2) carrying
 * 66 significant bits (this narrow constant is why x87 sin/cos loses accuracy
 * for large arguments; matching it exactly is required for bit accuracy).
 * Throughout this routine a 128-bit quantity 'hi:lo' denotes  (hi:lo) / 2^127.
 *
 * Three cases by the exponent of |x|:
 *   |x| < 1/2   : |x| is already below pi/4 - r = x, n = 0, no fold.
 *   |x| in [1/2,2) : at most one pi/2 fits - subtract it once if  x >= pi/2.
 *   |x| >= 2    : full remainder.  A restoring bit-serial division of
 *                 (aSig << expDiff) << 64  by pi/2 yields the quotient bits
 *                 (only the low ones matter) and the 128-bit remainder.
 *
 * Then the fold: the raw remainder is in [0, pi/2); if it exceeds pi/4 replace
 * it with pi/2 - remainder (now in (0, pi/4]), remember that r is negative,
 * and bump n.
 *
 * Returns n & 3.  Sets 'r' to |r| (>= 0, as float128_t) and 'rNeg' to the sign.
 * ---------------------------------------------------------------------- */
inline int sincos_reduce(Bit32s aExp, Bit64u aSig, float128_t &r, int &rNeg, softfloat_status_t &status)
{
    Bit32s expDiff = aExp - FLOATX80_EXP_BIAS;
    Bit64u rSig0, rSig1;
    Bit64u q = 0;

    if (expDiff < -1) {
        /* |x| < 1/2 < pi/4 : no reduction and no fold */
        r = softfloat_normRoundPackToF128(0, aExp - 0x10, aSig, 0, &status);
        rNeg = 0;
        return 0;
    }

    if (expDiff <= 0) {
        /* |x| in [1/2, 2) : at most one pi/2 to subtract */
        Bit64u xHi, xLo;
        shortShift128Right(aSig, 0, (expDiff == 0) ? 0 : 1, &xHi, &xLo);   /* x on the /2^127 scale */
        rSig0 = xHi; rSig1 = xLo;
        if (! softfloat_lt128(rSig0, rSig1, SC_PI2_HI, SC_PI2_LO)) {
            sub128(rSig0, rSig1, SC_PI2_HI, SC_PI2_LO, &rSig0, &rSig1);
            q = 1;
        }
    }
    else {
        /* |x| >= 2 : bit-serial truncated remainder.  Dividend is
           (aSig << expDiff) << 64  (so that quotient = x / (pi/2) on the
           /2^127 scale), divisor is pi/2. */
        Bit64u y1, y0;
        shortShift128Left(0, aSig, expDiff, &y1, &y0);   /* (y1:y0) = aSig << expDiff */
        rSig0 = 0; rSig1 = 0;
        for (int idx = 0; idx < 192; idx++) {
            Bit64u dbit =
                (idx < 64)  ? ((y1 >> (63 - idx)) & 1) :
                (idx < 128) ? ((y0 >> (127 - idx)) & 1) : 0;
            Bit64u carry = rSig0 >> 63;
            rSig0 = (rSig0 << 1) | (rSig1 >> 63);
            rSig1 = (rSig1 << 1) | dbit;
            q <<= 1;
            if (carry || ! softfloat_lt128(rSig0, rSig1, SC_PI2_HI, SC_PI2_LO)) {
                sub128(rSig0, rSig1, SC_PI2_HI, SC_PI2_LO, &rSig0, &rSig1);
                q |= 1;
            }
        }
    }

    /* fold to |r| <= pi/4 : if r > pi/4 then r := (pi/2) - r, rNeg, n++ */
    Bit64u p4Sig0, p4Sig1;
    shortShift128Right(SC_PI2_HI, SC_PI2_LO, 1, &p4Sig0, &p4Sig1);

    rNeg = 0;
    if (softfloat_lt128(p4Sig0, p4Sig1, rSig0, rSig1)) {
        sub128(SC_PI2_HI, SC_PI2_LO, rSig0, rSig1, &rSig0, &rSig1);
        rNeg = 1;
        q++;
    }

    r = softfloat_normRoundPackToF128(0, FLOATX80_EXP_BIAS - 0x10, rSig0, rSig1, &status);
    return (int)(q & 3);
}

/* -------------------------------------------------------------------------
 * get_c :  c = 2^k * (1.b1 b2 1),  from s = |r| in [1/4, pi/4].
 * index  = (lsb(exp) << 2) | (b1 << 1) | b2   in 0..7
 * ---------------------------------------------------------------------- */
inline void sincos_getc(float128_t s, float128_t &c, int &index)
{
    Bit32s exp = (s.v64 >> 48) & 0x7FFF;
    Bit64u b1 = (s.v64 >> 47) & 1;
    Bit64u b2 = (s.v64 >> 46) & 1;

    index = (int)(((exp & 1) << 2) | (b1 << 1) | b2);

    /* keep the integer bit + b1 + b2, force b3 = 1, zero the rest */
    c.v64 = (s.v64 & ~((BX_CONST64(1) << 45) - 1)) | (BX_CONST64(1) << 45);
    c.v0  = 0;
}

/* p ~ sin(d), q ~ cos(d)-1, for the table path (|d| small) */
inline void sincos_sincosd(float128_t d, float128_t &p, float128_t &q, softfloat_status_t &status)
{
    float128_t e = f128_mul_67_chop(d, d, &status);

    float128_t p1 = sc_U[3];
    p1 = f128_add_64_ne(f128_mul_67_chop(e, p1, &status), sc_U[2], &status);
    p1 = f128_add_64_ne(f128_mul_67_chop(e, p1, &status), sc_U[1], &status);
    p1 = f128_add_64_ne(f128_mul_67_chop(e, p1, &status), sc_U[0], &status);
    p1 = f128_mul_67_chop(e, p1, &status);
    p  = f128_add_64_ne(d, f128_mul_67_chop(p1, d, &status), &status);

    float128_t q1 = sc_V[3];
    q1 = f128_add_64_ne(f128_mul_67_chop(e, q1, &status), sc_V[2], &status);
    q1 = f128_add_64_ne(f128_mul_67_chop(e, q1, &status), sc_V[1], &status);
    q1 = f128_add_64_ne(f128_mul_67_chop(e, q1, &status), sc_V[0], &status);
    q  = f128_mul_64_ne(e, q1, &status);
}

/* Round a + b to a 64-bit (extF80) significand honouring the FPU mode.
   Round to odd before conversion to avoid double rounding. Only the final
   conversion determines C1, so discard round-up state from earlier steps. */
inline floatx80 sc_add_e64(float128_t a, float128_t b, softfloat_status_t &status)
{
    softfloat_clearRoundingUp(&status);

    return f128_to_extF80(f128_add(a, b, softfloat_round_odd, &status), &status);
}

inline floatx80 sincos_finish(float128_t head, float128_t f, float128_t g, softfloat_status_t &status)
{
    float128_t fg = f128_add_67_chop(f, g, &status);
    return sc_add_e64(head, fg, status);
}

// =========================================================================
// FSIN / FCOS core.  Delivers the single result of a standalone FSIN or FCOS.
//   n1 = n mod 4 from the reduction ;  rNeg = sign of r ;
//   n2 = 0 for FSIN, 1 for FCOS  (FCOS is sin shifted by one quadrant) ;
//   k1 = sign(x)  (0 for FCOS, which reduces |x|).
//
// n mod 4 selects the quadrant:  L = n&1 picks sin(r) vs cos(r) ; k2 = (n>>1)&1
// and the argument sign combine into the overall result sign.
//   L = 0 :  result = (-1)^(k1^k2^rNeg) * sin(|r|)
//   L = 1 :  result = (-1)^(k1^k2)      * cos(|r|)
// See the file header for why this is separate from sc_fsincos().
// =========================================================================
inline floatx80 sc_fsin_fcos(float128_t rabs, int rNeg, int n1, int n2, int k1, softfloat_status_t &status)
{
    int n  = (n1 + n2) & 3;
    int L  = n & 1;
    int k2 = (n >> 1) & 1;
    int s1 = k1 ^ k2;
    int s2 = rNeg;

    Bit32s rexp = (rabs.v64 >> 48) & 0x7FFF;

    if (rexp >= FLOATX80_EXP_BIAS - 2) {
        /* |r| >= 1/4 : table-driven.  sin(|r|)/cos(|r|) = sin(c+d)/cos(c+d),
           combined from the sin(c),cos(c) table and the sin(d),cos(d) polys;
           the result sign is folded into sigma/gamma, and the head + (f+g)
           add is the single destination rounding. */
        float128_t c; int index;
        sincos_getc(rabs, c, index);
        float128_t sigma = sc_sin_c(index);
        float128_t gamma = sc_cos_c(index);

        float128_t d = f128_add_67_chop(rabs, f128_negate(c), &status);   /* d = s' - c */
        float128_t p, q;
        sincos_sincosd(d, p, q, status);

        if (L == 0) {
            int s3 = s1 ^ s2;
            sigma = f128_setsign(sigma, s3);
            gamma = f128_setsign(gamma, s3);
            float128_t f = f128_mul_67_chop(sigma, q, &status);
            float128_t g = f128_mul_67_chop(gamma, p, &status);
            return sincos_finish(sigma, f, g, status);
        }
        else {
            sigma = f128_setsign(sigma, s1);
            gamma = f128_setsign(gamma, s1);
            p = f128_negate(p);
            float128_t f = f128_mul_67_chop(sigma, p, &status);
            float128_t g = f128_mul_67_chop(gamma, q, &status);
            return sincos_finish(gamma, f, g, status);
        }
    }

    /* |r| < 1/4 : direct polynomial.  Split odd/even powers into p and q over
       t = s*s, s = r*r, then
           sin(|r|) ~ |r| + |r|*(p + q)        (p,q from A1..A6)
           cos(|r|) ~ 1   + (p + q)            (p,q from B1..B6)   */
    float128_t s = f128_mul_e67(rabs, rabs, &status);       /* s = r*r  */
    float128_t t = f128_mul_e67(s, s, &status);             /* t = s*s  */

    if (L == 0) {
        /* result = (-1)^(s1^s2) * sin(|r|),  the sign folded into r */
        float128_t rr = f128_setsign(rabs, s1 ^ s2);

        /* p = s*(A1 + t*(A3 + t*A5)) ; q = t*(A2 + t*(A4 + t*A6)) */
        float128_t p = f128_mul_67_chop(t, sc_A[4], &status);
        p = f128_add_64_ne(p, sc_A[2], &status);
        p = f128_mul_67_chop(t, p, &status);
        p = f128_add_64_ne(p, sc_A[0], &status);
        p = f128_mul_67_chop(s, p, &status);

        float128_t q = f128_mul_67_chop(t, sc_A[5], &status);
        q = f128_add_64_ne(q, sc_A[3], &status);
        q = f128_mul_67_chop(t, q, &status);
        q = f128_add_64_ne(q, sc_A[1], &status);
        q = f128_mul_67_chop(t, q, &status);

        float128_t f = f128_add_64_ne(p, q, &status);
        float128_t rf = f128_mul_67_chop(rr, f, &status);
        return sc_add_e64(rr, rf, status);
    }
    else {
        /* result = (-1)^s1 * cos(|r|),  cos being even */
        /* p = s*(B1 + t*(B3 + t*B5)) ; q = t*(B2 + t*(B4 + t*B6)) */
        float128_t p = f128_mul_67_chop(t, sc_B[4], &status);
        p = f128_add_64_ne(p, sc_B[2], &status);
        p = f128_mul_67_chop(t, p, &status);
        p = f128_add_64_ne(p, sc_B[0], &status);
        p = f128_mul_67_chop(s, p, &status);

        float128_t q = f128_mul_67_chop(t, sc_B[5], &status);
        q = f128_add_64_ne(q, sc_B[3], &status);
        q = f128_mul_67_chop(t, q, &status);
        q = f128_add_64_ne(q, sc_B[1], &status);
        q = f128_mul_67_chop(t, q, &status);

        float128_t f  = f128_add_67_chop(p, q, &status);
        float128_t one = f128_setsign(f128_one, s1);
        return sc_add_e64(one, f128_xorsign(f, s1), status);   /* +-(1 + (p+q)) */
    }
}

// =========================================================================
// FSINCOS core : compute  sin(x)  AND  cos(x)  in one call, by the head+tail
// method (see the file header: this is a DIFFERENT computation from sc_fsin_fcos,
// and matches only the FSINCOS instruction, not standalone FSIN/FCOS).
//   n1 = n mod 4 ;  rNeg = sign of r ;  k1 = sign(x).
//
// Both sin(r) and cos(r) are formed as a head (the dominant term) plus a tail
// (the correction), kept separate until the final per-result rounding.  n even
// vs odd swaps which of {sin,cos}(r) feeds the sin(x) result and which feeds
// cos(x); the quadrant/argument signs give sgn_sin, sgn_cos.
// =========================================================================
inline void sc_fsincos(float128_t rabs, int rNeg, int n1, int k1,
                       floatx80 &sinx, floatx80 &cosx, softfloat_status_t &status)
{
    int k2 = n1 & 1;
    int k3 = (n1 >> 1) & 1;
    int sgn_sin = k1 ^ k3;
    int sgn_cos = k2 ^ k3;

    float128_t sin_head, sin_tail, cos_head, cos_tail;

    Bit32s rexp = (rabs.v64 >> 48) & 0x7FFF;

    if (rexp >= FLOATX80_EXP_BIAS - 2) {
        /* |r| >= 1/4 : table-driven.
           sin(r): head = sigma,  tail = gamma*p + sigma*q   (then sign of r)
           cos(r): head = gamma,  tail = gamma*q - sigma*p                    */
        float128_t c; int index;
        sincos_getc(rabs, c, index);
        float128_t sigma = sc_sin_c(index);
        float128_t gamma = sc_cos_c(index);

        float128_t d = f128_add_67_chop(rabs, f128_negate(c), &status);
        float128_t p, q;
        sincos_sincosd(d, p, q, status);

        float128_t gp = f128_mul_67_chop(gamma, p, &status);
        float128_t sq = f128_mul_67_chop(sigma, q, &status);
        sin_tail = f128_add_67_chop(gp, sq, &status);
        if (rNeg) sin_tail = f128_negate(sin_tail);

        float128_t sp = f128_mul_67_chop(sigma, p, &status);
        float128_t gq = f128_mul_67_chop(gamma, q, &status);
        cos_tail = f128_add_67_chop(f128_negate(sp), gq, &status);

        sin_head = rNeg ? f128_negate(sigma) : sigma;
        cos_head = gamma;
    }
    else {
        /* |r| < 1/4 : direct polynomial (single Horner in s = r*r).
           sin(r): head = r,   tail = r * s*(A1 + s*(A2 + ... + s*A6))
           cos(r): head = 1,   tail =     s*(B1 + s*(B2 + ... + s*B6))        */
        float128_t rsigned = rNeg ? f128_negate(rabs) : rabs;
        sin_head = rsigned;
        cos_head = f128_one;

        float128_t s = f128_mul_e67(rabs, rabs, &status);   /* s = r*r */

        float128_t p = sc_A[5];
        p = f128_add_64_ne(f128_mul_67_chop(s, p, &status), sc_A[4], &status);
        p = f128_add_64_ne(f128_mul_67_chop(s, p, &status), sc_A[3], &status);
        p = f128_add_64_ne(f128_mul_67_chop(s, p, &status), sc_A[2], &status);
        p = f128_add_64_ne(f128_mul_67_chop(s, p, &status), sc_A[1], &status);
        p = f128_add_64_ne(f128_mul_67_chop(s, p, &status), sc_A[0], &status);
        p = f128_mul_64_ne(s, p, &status);
        sin_tail = f128_mul_67_chop(rsigned, p, &status);

        float128_t qq = sc_B[5];
        qq = f128_add_64_ne(f128_mul_67_chop(s, qq, &status), sc_B[4], &status);
        qq = f128_add_64_ne(f128_mul_67_chop(s, qq, &status), sc_B[3], &status);
        qq = f128_add_64_ne(f128_mul_67_chop(s, qq, &status), sc_B[2], &status);
        qq = f128_add_64_ne(f128_mul_67_chop(s, qq, &status), sc_B[1], &status);
        qq = f128_add_64_ne(f128_mul_67_chop(s, qq, &status), sc_B[0], &status);
        cos_tail = f128_mul_67_chop(s, qq, &status);
    }

    /* reconstruction: n even -> sin(x) from sin(r), cos(x) from cos(r);
       n odd -> they swap.  Each result is  +-head +- tail  rounded once. */
    float128_t s_head, s_tail, c_head, c_tail;
    if (k2 == 0) {
        s_head = sin_head; s_tail = sin_tail;
        c_head = cos_head; c_tail = cos_tail;
    }
    else {
        s_head = cos_head; s_tail = cos_tail;
        c_head = sin_head; c_tail = sin_tail;
    }

    sinx = sc_add_e64(f128_xorsign(s_head, sgn_sin), f128_xorsign(s_tail, sgn_sin), status);
    cosx = sc_add_e64(f128_xorsign(c_head, sgn_cos), f128_xorsign(c_tail, sgn_cos), status);
}

// =================================================
// FSINCOS / FSIN / FCOS
// =================================================

BX_CPP_INLINE void sincos_invalid(floatx80 *sin_a, floatx80 *cos_a, floatx80 a)
{
    if (sin_a) *sin_a = a;
    if (cos_a) *cos_a = a;
}

BX_CPP_INLINE void sincos_tiny_argument(floatx80 *sin_a, floatx80 *cos_a, floatx80 a)
{
    if (sin_a) *sin_a = a;
    if (cos_a) *cos_a = floatx80_one;
}

inline int fsincos(floatx80 a, floatx80 *sin_a, floatx80 *cos_a, softfloat_status_t &status)
{
    Bit64u aSig;
    Bit32s aExp;
    int aSign;

    // handle unsupported extended double-precision floating encodings
    if (extF80_isUnsupported(a)) {
        goto invalid;
    }

    aSig = extF80_fraction(a);
    aExp = extF80_exp(a);
    aSign = extF80_sign(a);

    if (aExp == 0x7FFF) {
        if (aSig << 1) {
            sincos_invalid(sin_a, cos_a, softfloat_propagateNaNExtF80UI(a.signExp, aSig, 0, 0, &status));
            return 0;
        }
    invalid:
        softfloat_raiseFlags(&status, softfloat_flag_invalid);
        sincos_invalid(sin_a, cos_a, floatx80_default_nan);
        return 0;
    }

    if (! aExp) {
        if (! aSig) {
            sincos_tiny_argument(sin_a, cos_a, a);
            return 0;
        }

        softfloat_raiseFlags(&status, softfloat_flag_denormal);

        struct exp32_sig64 normExpSig = softfloat_normSubnormalExtF80Sig(aSig);
        aExp = normExpSig.exp + 1;
        aSig = normExpSig.sig;

        /* true denormal (|x| < 2^-16382): sin(x) = x to well beyond working
           precision, but the result is subnormal, so deliver it through the
           standard round/pack - a masked underflow flushes it gradually, an
           unmasked one applies the 0x6000 exponent bias.  cos(x) = 1. */
        if (aExp <= 0) {
            softfloat_raiseFlags(&status, softfloat_flag_inexact);
            if (cos_a)
                *cos_a = floatx80_one;
            if (sin_a) {
                softfloat_raiseFlags(&status, softfloat_flag_underflow);
                *sin_a = softfloat_roundPackToExtF80(aSign, aExp, aSig, 0, 80, &status);
            }
            return 0;
        }
    }

    Bit32s expDiff = aExp - FLOATX80_EXP_BIAS;

    /* argument too large for reduction */
    if (expDiff >= 63)
        return -1;

    softfloat_raiseFlags(&status, softfloat_flag_inexact);

    if (expDiff < -68) {       /* |x| < 2^-68 : sin(x) = x, cos(x) = 1 */
        floatx80 xr = packFloatx80(aSign, aExp, aSig);
        sincos_tiny_argument(sin_a, cos_a, xr);
        return 0;
    }

    int rNeg;
    float128_t r;
    int n1 = sincos_reduce(aExp, aSig, r, rNeg, status);

    /* FSINCOS and standalone FSIN/FCOS use different internal routines on
       real hardware (see the file header) - dispatch accordingly. */
    if (sin_a && cos_a) {
        sc_fsincos(r, rNeg, n1, aSign, *sin_a, *cos_a, status);             /* FSINCOS */
    }
    else if (sin_a) {
        *sin_a = sc_fsin_fcos(r, rNeg, n1, /*n2*/ 0, /*k1*/ aSign, status); /* FSIN  */
    }
    else {
        *cos_a = sc_fsin_fcos(r, rNeg, n1, /*n2*/ 1, /*k1*/ 0, status);     /* FCOS  */
    }

    return 0;
}

inline int fsin(floatx80 &a, softfloat_status_t &status)
{
    return fsincos(a, &a, NULL, status);
}

inline int fcos(floatx80 &a, softfloat_status_t &status)
{
    return fsincos(a, NULL, &a, status);
}


#undef BX_CPP_INLINE
#undef BX_CONST64
#undef BX_LITTLE_ENDIAN
#undef BX_HAVE___BUILTIN_CLZ
#undef BX_HAVE_INT128
#undef FLOAT128
#undef SOFTFLOAT_FAST_DIV64TO32
#undef USE_estimateDiv128To64
#undef softfloat_types_h
#undef primitiveTypes_h
#undef wordIncr
#undef indexWord
#undef indexWordHi
#undef indexWordLo
#undef indexMultiword
#undef indexMultiwordHi
#undef indexMultiwordLo
#undef indexMultiwordHiBut
#undef indexMultiwordLoBut
#undef INIT_UINTM4
#undef opts_GCC_h
#undef SOFTFLOAT_BUILTIN_CLZ
#undef SOFTFLOAT_INTRINSIC_INT128
#undef softfloat_countLeadingZeros16
#undef softfloat_countLeadingZeros32
#undef softfloat_countLeadingZeros64
#undef softfloat_mul64ByShifted32To128
#undef softfloat_mul64To128
#undef softfloat_mul128By32
#undef softfloat_mul128To256M
#undef primitives_h
#undef softfloat_approxRecip32_1
#undef internals_h
#undef signF16UI
#undef expF16UI
#undef fracF16UI
#undef packToF16UI
#undef isNaNF16UI
#undef signF32UI
#undef expF32UI
#undef fracF32UI
#undef packToF32UI
#undef isNaNF32UI
#undef signF64UI
#undef expF64UI
#undef fracF64UI
#undef packToF64UI
#undef isNaNF64UI
#undef signExtF80UI64
#undef expExtF80UI64
#undef packToExtF80UI64
#undef isNaNExtF80UI
#undef signF128UI64
#undef expF128UI64
#undef fracF128UI64
#undef packToF128UI64
#undef isNaNF128UI
#undef softfloat_extra_h
#undef softfloat_h
#undef FLOATX80
#undef RAISE_SW_C1
#undef specialize_h
#undef ui8_fromPosOverflow
#undef ui8_fromNegOverflow
#undef ui8_fromNaN
#undef i8_fromPosOverflow
#undef i8_fromNegOverflow
#undef i8_fromNaN
#undef ui8_minValue
#undef ui8_maxValue
#undef i8_minNegativeValue
#undef i8_maxPositiveValue
#undef ui16_fromPosOverflow
#undef ui16_fromNegOverflow
#undef ui16_fromNaN
#undef i16_fromPosOverflow
#undef i16_fromNegOverflow
#undef i16_fromNaN
#undef ui16_minValue
#undef ui16_maxValue
#undef i16_minNegativeValue
#undef i16_maxPositiveValue
#undef ui32_fromPosOverflow
#undef ui32_fromNegOverflow
#undef ui32_fromNaN
#undef i32_fromPosOverflow
#undef i32_fromNegOverflow
#undef i32_fromNaN
#undef ui32_minValue
#undef ui32_maxValue
#undef i32_minNegativeValue
#undef i32_maxPositiveValue
#undef ui64_fromPosOverflow
#undef ui64_fromNegOverflow
#undef ui64_fromNaN
#undef i64_fromPosOverflow
#undef i64_fromNegOverflow
#undef i64_fromNaN
#undef ui64_minValue
#undef ui64_maxValue
#undef i64_minNegativeValue
#undef i64_maxPositiveValue
#undef defaultNaNF16UI
#undef softfloat_isSigNaNF16UI
#undef defaultNaNF32UI
#undef softfloat_isSigNaNF32UI
#undef defaultNaNF64UI
#undef softfloat_isSigNaNF64UI
#undef defaultNaNExtF80UI64
#undef defaultNaNExtF80UI0
#undef softfloat_isSigNaNExtF80UI
#undef defaultNaNF128UI64
#undef defaultNaNF128UI0
#undef softfloat_isSigNaNF128UI
#undef _SOFTFLOAT_SPECIALIZE_H_
#undef FLOAT16_EXP_BIAS
#undef FLOAT32_EXP_BIAS
#undef FLOAT64_EXP_BIAS
#undef floatx80_default_nan_exp
#undef floatx80_default_nan_fraction
#undef FLOATX80_EXP_BIAS
#undef PACK_FLOAT_128
#undef _FPU_CONSTANTS_H_
#undef FLOATX80_PI_EXP
#undef FLOAT_PI_HI
#undef FLOAT_PI_LO
#undef FLOATX80_PI2_EXP
#undef FLOATX80_PI4_EXP
#undef BX_FPATAN_CONSTANTS_H
#undef FPATAN_PI_HI
#undef FPATAN_PI_LO
#undef FPATAN_PIBY2_HI
#undef FPATAN_PIBY2_LO
#undef FPATAN_A1_HI
#undef FPATAN_A1_LO
#undef FPATAN_A2_HI
#undef FPATAN_A2_LO
#undef FPATAN_A3_HI
#undef FPATAN_A3_LO
#undef FPATAN_A4_HI
#undef FPATAN_A4_LO
#undef FPATAN_B1_HI
#undef FPATAN_B1_LO
#undef FPATAN_B2_HI
#undef FPATAN_B2_LO
#undef FPATAN_B3_HI
#undef FPATAN_B3_LO
#undef FPATAN_B4_HI
#undef FPATAN_B4_LO
#undef FPATAN_B5_HI
#undef FPATAN_B5_LO
#undef FPATAN_B6_HI
#undef FPATAN_B6_LO
#undef _SOFTFLOAT_HELPERS_H_
#undef F128_WIDE_PRECISION
#undef FPATAN_SIGNBIT
#undef FLOATX80_3PI4_EXP
#undef FLOAT_3PI4_HI
#undef FLOAT_3PI4_LO
#undef BX_FSINCOS_CONSTANTS_H
#undef FSINCOS_A1_HI
#undef FSINCOS_A1_LO
#undef FSINCOS_A2_HI
#undef FSINCOS_A2_LO
#undef FSINCOS_A3_HI
#undef FSINCOS_A3_LO
#undef FSINCOS_A4_HI
#undef FSINCOS_A4_LO
#undef FSINCOS_A5_HI
#undef FSINCOS_A5_LO
#undef FSINCOS_A6_HI
#undef FSINCOS_A6_LO
#undef FSINCOS_B1_HI
#undef FSINCOS_B1_LO
#undef FSINCOS_B2_HI
#undef FSINCOS_B2_LO
#undef FSINCOS_B3_HI
#undef FSINCOS_B3_LO
#undef FSINCOS_B4_HI
#undef FSINCOS_B4_LO
#undef FSINCOS_B5_HI
#undef FSINCOS_B5_LO
#undef FSINCOS_B6_HI
#undef FSINCOS_B6_LO
#undef FSINCOS_U1_HI
#undef FSINCOS_U1_LO
#undef FSINCOS_U2_HI
#undef FSINCOS_U2_LO
#undef FSINCOS_U3_HI
#undef FSINCOS_U3_LO
#undef FSINCOS_U4_HI
#undef FSINCOS_U4_LO
#undef FSINCOS_V1_HI
#undef FSINCOS_V1_LO
#undef FSINCOS_V2_HI
#undef FSINCOS_V2_LO
#undef FSINCOS_V3_HI
#undef FSINCOS_V3_LO
#undef FSINCOS_V4_HI
#undef FSINCOS_V4_LO
#undef SC_SIGNBIT
#undef SC_PI2_HI
#undef SC_PI2_LO
