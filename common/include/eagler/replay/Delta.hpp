#pragma once
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <vector>

// WebAssembly and native replay scalars are little endian. Never copy a struct
// (including its padding), pointers or a container across the wire.
namespace eagler::replay {
using Bytes = std::vector<uint8_t>;
inline uint32_t word(const uint8_t* p) {
    uint32_t n;
    std::memcpy(&n, p, 4);
    return n;
}

struct DeltaWriter {
    Bytes bytes;
    uint32_t from, end;
    // The opening packet includes a native replay containing one empty stage.
    // Each following packet holds only complete input triples, FPS and events.
    void put(uint32_t n) {
        auto p = reinterpret_cast<const uint8_t*>(&n);
        bytes.insert(bytes.end(), p, p + 4);
    }
    template<class T> void scalar(T v) {
        static_assert(sizeof(v) == 4);
        put(word(reinterpret_cast<const uint8_t*>(&v)));
    }
    template<class Inputs, class Encode>
    bool begin(uint32_t number, uint32_t offset, uint32_t frames, const Inputs& input,
               const Bytes& rates, Encode encode) {
        bytes.clear();
        from = offset;
        end = std::min(frames, from + 256);
        if (end <= from || rates.size() < (end + 29) / 30) return false;
        Bytes head;
        if (!from && (!encode(head) || head.empty() || head.size() > 16384)) return false;
        put(0); put(number); put(from); put(end - from); put(head.size());
        bytes.insert(bytes.end(), head.begin(), head.end());
        auto data = reinterpret_cast<const uint8_t*>(input.data());
        bytes.insert(bytes.end(), data + 6 * from, data + 6 * end);
        bytes.insert(bytes.end(), rates.begin() + (from + 29) / 30, rates.begin() + (end + 29) / 30);
        return true;
    }
    template<class Events, class Write> void events(const Events& stream, Write write) {
        const auto pos = bytes.size();
        put(0);
        auto it = std::lower_bound(stream.begin(), stream.end(), from,
            [](const auto& e, uint32_t start){return e.frame < start;});
        uint32_t count = 0;
        for (; it != stream.end() && it->frame < end; ++it) {
            put(it->frame);
            write(*it);
            ++count;
        }
        std::memcpy(bytes.data() + pos, &count, 4);
    }
    template<class T> void touch(const T& t) {
        put(t.mode); scalar(t.x); scalar(t.y);
    }
    const uint8_t* finish() {
        uint32_t size = bytes.size();
        std::memcpy(bytes.data(), &size, 4);
        return bytes.data();
    }
};

struct DeltaReader {
    const uint8_t *head, *keys, *fps, *next, *limit;
    uint32_t stage, from, count, size;
    bool parse(const uint8_t* p, uint32_t length) {
        if (length < 20 || length > 32768 || word(p) != length) return false;
        stage = word(p + 4); from = word(p + 8); count = word(p + 12); size = word(p + 16);
        if (!stage || stage > 7 || from > 2097152 || !count || count > 256 ||
            size > 16384 || bool(size) != (from == 0)) return false;
        const auto samples = (from + count + 29) / 30 - (from + 29) / 30;
        if (20 + size + count * 6 + samples > length) return false;
        if (size && (size < 36 || word(p + 20 + 32) > 1024)) return false;
        head = p + 20; keys = head + size; fps = keys + count * 6;
        next = fps + samples; limit = p + length;
        return true;
    }
    template<class T> void scalar(T& v) {
        static_assert(sizeof(v) == 4);
        std::memcpy(&v, next, 4);
        next += 4;
    }
    template<class T> bool touch(T& t) {
        auto mode = word(next);
        next += 4;
        if (!mode || mode > 2) return false;
        t.mode = decltype(t.mode)(mode);
        scalar(t.x); scalar(t.y);
        return t.valid();
    }
    template<class T, class Read> bool events(std::vector<T>& out, unsigned stride, Read read) {
        if (limit - next < 4) return false;
        const auto n = word(next);
        next += 4;
        if (n > count || limit - next < n * stride) return false;
        for (unsigned i = 0; i < n; ++i) {
            T e{};
            scalar(e.frame);
            if (e.frame < from || e.frame >= from + count ||
                (!out.empty() && e.frame <= out.back().frame) || !read(e)) return false;
            out.push_back(e);
        }
        return true;
    }
    template<class N> bool append(N& frames, Bytes& input, Bytes& rates) const {
        if (frames != from || input.size() != 6 * from || rates.size() != (from + 29) / 30) return false;
        input.insert(input.end(), keys, fps);
        rates.insert(rates.end(), fps, fps + (from + count + 29) / 30 - (from + 29) / 30);
        frames += count;
        return true;
    }
    // th15 and th17 keep header, keys, then FPS in a single decoded array.
    // Only the last stage may grow. No cursor points into that vector.
    template<class Stage> bool appendPacked(Stage& s, Bytes& bytes, unsigned header) const {
        auto start = s.offset + header;
        if (s.number != stage || s.frames != from || start + s.payload_size != bytes.size()) return false;
        bytes.insert(bytes.begin() + start + from * 6, keys, fps);
        bytes.insert(bytes.end(), fps, fps + (from + count + 29) / 30 - (from + 29) / 30);
        s.frames += count;
        s.payload_size = bytes.size() - start;
        std::memcpy(bytes.data() + s.offset + 4, &s.frames, 4);
        std::memcpy(bytes.data() + s.offset + 8, &s.payload_size, 4);
        return true;
    }
};
} // namespace eagler::replay
