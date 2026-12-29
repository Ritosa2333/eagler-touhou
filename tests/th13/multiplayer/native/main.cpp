#include "harness/test_framework.hpp"

int main() {
    bool selected = false;
    for (const auto& test : th13test::registry()) {
        std::printf("# registered: %s\n", test.name);
        if (th13test::case_filter_allows(test.name)) selected = true;
    }
    if (!selected) {
        std::fprintf(stderr, "No multiplayer test matched TH13_CASE_FILTER\n");
        return 1;
    }
    return th13test::run_all("multiplayer");
}
