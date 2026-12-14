#include "Lzss.hpp"

#include <algorithm>
#include <cstring>

namespace th16 {

bool Lzss::decode(const u8* input, u32 size, u8* output, u32 capacity, u32& written) noexcept {
    constexpr u32 window = sizeof dictionary, mask = window - 1;
    u32 cursor = 0, buffer = 0, available = 0;
    written = 0;
    auto bits = [&](u32 count) {
        while (available < count) {
            buffer = (buffer << 8) | (cursor < size ? input[cursor++] : 0);
            available += 8;
        }
        available -= count;
        return (buffer >> available) & ((1u << count) - 1);
    };
    bool ok = true;
    for (;;) {
        if (bits(1)) {
            if (written == capacity) { ok = false; break; }
            output[written++] = u8(bits(8));
            continue;
        }
        const u32 offset = bits(13);
        if (!offset) break;
        const u32 length = bits(4) + 3;
        if (length > capacity - written) { ok = false; break; }

        // 同 th15 / th17，直接从已解出的字节回看。字典从 1 开始，引用当前写入位置时回看整个窗口。
        const u32 distance = ((written - offset) & mask) + 1;
        auto* dst = output + written;
        if (distance > written) {
            // 匹配可能从上一条目的字典跨入本条目，甚至和正在写入的部分重叠。
            for (u32 i = 0; i < length; ++i)
                dst[i] = written + i < distance ? dictionary[(offset + i) & mask] : output[written + i - distance];
        } else {
            const auto* src = dst - distance;
            if (length <= distance) std::memcpy(dst, src, length);
            else if (distance == 1) std::memset(dst, *src, length);
            else for (u32 i = 0; i < length; ++i) dst[i] = src[i];
        }
        written += length;
    }
    // 仅在结束时写回末尾的一圈。缓冲区不足时也保留成功解出的部分。
    if (written) {
        const u32 retained = std::min(written, window), tail = written - retained;
        const u32 start = (tail + 1) & mask, first = std::min(retained, window - start);
        std::memcpy(dictionary + start, output + tail, first);
        if (first < retained) std::memcpy(dictionary, output + tail + first, retained - first);
    }
    return ok;
}

std::vector<u8> Lzss::encode(const u8* input, u32 size) {
    begin_encode(input, size);
    while (!step_encode(~0u)) {
    }
    return std::move(output);
}

void Lzss::encode_bit(bool value) {
    if (value) byte |= mask;
    mask >>= 1;
    if (!mask) {
        output.push_back(byte);
        byte = 0;
        mask = 0x80;
    }
}

void Lzss::encode_bits(u32 value, u32 count) {
    while (count--) encode_bit(value & (1u << count));
}

void Lzss::begin_encode(const u8* input, u32 size) {
    std::memset(dictionary, 0, sizeof(dictionary));
    std::memset(tree, 0, sizeof(tree));
    output.clear();
    output.reserve(size + size / 8 + 4);
    encoding = input;
    encoding_size = size;
    byte = 0;
    mask = 0x80;
    cursor = 0;
    head = 1;
    available = std::min<u32>(18, size);
    length = position = 0;
    encoding_done = false;
    for (i32 i = 0; i < available; ++i) dictionary[head + i] = input[cursor++];
    tree[8192].right = head;
    tree[head].parent = 8192;
}

bool Lzss::step_encode(u32 budget) {
    if (encoding_done) return true;
    u32 consumed_total = 0;
    while (available > 0) {
        length = std::min(length, available);
        i32 consumed;
        if (length < 3) {
            consumed = 1;
            encode_bit(true);
            encode_bits(dictionary[head], 8);
        } else {
            consumed = length;
            encode_bit(false);
            encode_bits(u32(position), 13);
            encode_bits(u32(length - 3), 4);
        }
        for (i32 i = 0; i < consumed; ++i) {
            erase((head + 18) & 8191);
            if (cursor < encoding_size) dictionary[(head + 18) & 8191] = encoding[cursor++];
            else --available;
            head = (head + 1) & 8191;
            if (available) length = add(head, position);
        }
        consumed_total += u32(consumed);
        if (available > 0 && consumed_total >= budget) return false;
    }
    encode_bit(false);
    encode_bits(0, 13);
    encoding_done = true;
    encoding = nullptr;
    // 编码器只交付完整字节；解码器对末尾零填充，故省略尾部全零的半字节终止符
    return true;
}

i32 Lzss::add(i32 node, i32& match_pos) noexcept {
    if (!node) return 0;
    i32 current = tree[8192].right, best = 0;
    for (;;) {
        i32 count = 0, delta = 0;
        for (; count < 18; ++count) {
            delta = i32(dictionary[(node + count) & 8191]) - dictionary[(current + count) & 8191];
            if (delta) break;
        }
        if (count >= best) {
            best = count;
            match_pos = current;
            if (best >= 18) {
                replace(current, node);
                return best;
            }
        }
        i32& child = delta >= 0 ? tree[current].right : tree[current].left;
        if (!child) {
            child = node;
            tree[node] = {current, 0, 0};
            return best;
        }
        current = child;
    }
}

void Lzss::erase(i32 node) noexcept {
    if (!tree[node].parent) return;
    if (!tree[node].right) contract(node, tree[node].left);
    else if (!tree[node].left) contract(node, tree[node].right);
    else {
        i32 next = tree[node].left;
        while (tree[next].right) next = tree[next].right;
        erase(next);
        replace(node, next);
    }
}

void Lzss::contract(i32 old_node, i32 new_node) noexcept {
    const i32 parent = tree[old_node].parent;
    tree[new_node].parent = parent;
    if (tree[parent].right == old_node) tree[parent].right = new_node;
    else tree[parent].left = new_node;
    tree[old_node].parent = 0;
}

void Lzss::replace(i32 old_node, i32 new_node) noexcept {
    const i32 parent = tree[old_node].parent;
    if (tree[parent].left == old_node) tree[parent].left = new_node;
    else tree[parent].right = new_node;
    tree[new_node] = tree[old_node];
    tree[tree[new_node].left].parent = new_node;
    tree[tree[new_node].right].parent = new_node;
    tree[old_node].parent = 0;
}

}  // namespace th16
