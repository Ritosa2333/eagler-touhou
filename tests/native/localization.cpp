#include "Localization.hpp"
#include <cstring>
#include <vector>

int main() {
    using namespace th15;
    static unsigned reads = 0;
    Localization::SetTableReader([](const char* name) -> std::vector<u8> {
        if (std::strcmp(name, "themes.etl") != 0) return {};
        ++reads;
        return {'E', 'T', 'L', '1', 1, 0, 0, 0,
                7, 0, 0, 0, 0, 0, 2, 0, 'O', 'K'};
    });

    if (std::strcmp(Localization::MusicTitle(7, "Original"), "OK") != 0) return 1;
    if (std::strcmp(Localization::MusicTitle(8, "Original"), "Original") != 0) return 2;
    return reads == 1 ? 0 : 3;
}
