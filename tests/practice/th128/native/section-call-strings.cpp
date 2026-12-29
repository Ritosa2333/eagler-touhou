#include "practice/Thprac128SectionData.hpp"
#include <iostream>
#include <iterator>
#include <stdexcept>

int main() {
    using namespace th128::practice::section_data;
    unsigned calls = 0;
    for (const auto& row : rows) {
        std::size_t cursor = row.begin, end = cursor + row.count;
        auto read = [&]() {
            if (cursor >= end || cursor >= std::size(words)) throw std::runtime_error("section overflow");
            return words[cursor++];
        };
        for (unsigned regions = read(); regions; --regions) {
            cursor += 2;
            for (unsigned commands = read(); commands; --commands) {
                cursor += 2;
                const auto opcode = read();
                cursor += 5;
                const auto size = read();
                if (opcode != 11) { cursor += size; continue; }
                const auto bytes = read();
                if (size < 2 || !bytes || bytes > (size - 1) * 4) return 1;
                bool terminated = false;
                for (unsigned i = 0; i < size - 1; ++i) {
                    const auto word = read();
                    for (unsigned j = 0; j < 4 && i * 4 + j < bytes; ++j) {
                        const auto ch = (word >> (j * 8)) & 0xff;
                        if ((i == 0 && j == 0 && !ch) || (ch && (terminated || ch < 32 || ch > 126))) {
                            std::cerr << "Invalid ECL call string in section " << row.section << '\n';
                            return 1;
                        }
                        if (!ch) terminated = true;
                    }
                }
                if (!terminated) return 1;
                ++calls;
            }
        }
        if (cursor != end) return 1;
    }
    std::cout << calls;
}
