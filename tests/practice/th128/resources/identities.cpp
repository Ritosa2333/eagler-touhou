#include "practice/Thprac128Source.hpp"
#include <iostream>

int main() {
    for (const auto& item : th128::practice::source_detail::identities)
        std::cout << item.name << '\t' << item.bytes << '\t' << item.sha256 << '\n';
}
