#include "harness/test_framework.hpp"

int main() {
    for (const auto& test : th13test::registry()) std::printf("# registered: %s\n", test.name);
    return th13test::run_all("multiplayer");
}
