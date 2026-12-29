#include "LanguageFont.hpp"
#include <iostream>

int main(int argc, char** argv) {
    if (argc != 2 && argc != 3) return 2;
    using namespace th16::sdl::paths;
    assets = argv[1];
    if (argc == 3) language = argv[2];
    language_font = pack_font();
    std::cout << language_root() << '\n' << font_path("thcrap.otf");
}
