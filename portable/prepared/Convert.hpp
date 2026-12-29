#pragma once

#include "Content.hpp"
#include <bit>
#include <cmath>
#include <nlohmann/json.hpp>
#include <stdexcept>

namespace th12host::prepared {

using Json = nlohmann::json;
using u32 = std::uint32_t;

inline void require(bool condition, const std::string& reason) {
    if (!condition)
        throw std::runtime_error(reason);
}

inline const auto& array(const Json& value, std::size_t limit) {
    require(value.is_array() && value.size() <= limit, "invalid array");
    return value.get_ref<const Json::array_t&>();
}

inline const std::string& text(const Json& value) {
    const auto& result = value.get_ref<const std::string&>();
    require(result.find('\0') == result.npos, "invalid text");
    return result;
}

inline u32 number(const Json& value, u32 limit = UINT32_MAX) {
    require(value.is_number_unsigned() && value.get<std::uint64_t>() <= limit, "invalid unsigned value");
    return value.get<u32>();
}

// Original ANM words include negative ids and raw IEEE-754 bit patterns.
inline u32 bits(const Json& value) {
    if (value.is_number_unsigned())
        return number(value);
    require(value.is_number_integer() && value.get<std::int64_t>() >= INT32_MIN, "invalid command word");
    return static_cast<u32>(value.get<std::int32_t>());
}

struct Writer {
    Bytes data;
    void append(const std::string& value) { data.insert(data.end(), value.begin(), value.end()); }
    void string(const Json& value) {
        const auto& s = text(value);
        word(static_cast<u32>(s.size()));
        append(s);
    }
    void half(u32 value) {
        data.push_back(static_cast<std::uint8_t>(value));
        data.push_back(static_cast<std::uint8_t>(value >> 8));
    }
    void word(u32 value) {
        half(value);
        half(value >> 16);
    }
    void real(float value) {
        require(std::isfinite(value), "invalid float");
        word(std::bit_cast<u32>(value));
    }
    void patch(std::size_t offset, u32 value) {
        for (int i = 0; i < 4; ++i)
            data.at(offset + i) = static_cast<std::uint8_t>(value >> (8 * i));
    }
};

void presentation(Files& files, const Json& atlases, const Json& menu);
void tables(Files& files, const Json& atlases, const Json& menu, const Json& sounds, const Json& music,
            const Json& camera);

} // namespace th12host::prepared
