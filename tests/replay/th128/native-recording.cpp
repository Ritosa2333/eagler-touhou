#include "game/NativeRunReplay.hpp"
#include <iostream>

using th128::record::NativeRunReplay;

void emit(const NativeRunReplay& run) {
    const auto bytes = run.snapshot(1281268800, 123456789, run.stage(), 0,
                                    {'T', 'E', 'S', 'T', ' ', ' ', ' ', ' '});
    constexpr char hex[] = "0123456789abcdef";
    for (auto b : bytes) std::cout << hex[b >> 4] << hex[b & 15];
    std::cout << '\n';
}

void movement(NativeRunReplay& run, double start) {
    run.append({16, 16, 0}, false, 60, start + 1. / 60);
    run.append({16, 0, 0}, false, 60, start + 2. / 60);
    run.append({0, 0, 16}, false, 60, start + 3. / 60);
}

int main() {
    auto chapter = NativeRunReplay::practice();
    chapter.begin(3, 1, 34772, 0, 0, 123456789, 0, 54321, 12345, 800, 0, 51200);
    movement(chapter, 0);
    emit(chapter);

    auto route = NativeRunReplay::practice();
    route.begin(1, 1, 34772, 0, 0, 123456789, 0, 54321, 30000, 800, 0, 51200);
    movement(route, 0);
    route.append({1, 1, 0}, true, 60, 4. / 60);
    route.begin(4, 1, 4056, 0, 0, 123456789, 0, 54321, 30000, 800, 0, 51200);
    movement(route, 4. / 60);
    emit(route);

    NativeRunReplay ordinary;
    ordinary.begin(1, 1, 34772, 0, 0, 0, 0, 100000, 30000, 0, 0, 51200);
    for (unsigned frame = 0; frame < 11806; ++frame)
        ordinary.append({512, 0, 0}, false, 60, (frame + 1) / 60., {1, -576, 51200});
    emit(ordinary);
    ordinary.append({513, 1, 0}, true, 60, 11807. / 60);
    ordinary.append({512, 0, 1}, true, 60, 11808. / 60);
    ordinary.append({544, 32, 0}, true, 60, 11809. / 60);
    emit(ordinary);

    auto touch = NativeRunReplay::practice();
    touch.begin(1, 1, 34772, 0, 0, 0, 0, 100000, 30000, 3000, 0, 51200);
    for (unsigned frame = 0; frame < 11; ++frame)
        touch.append({}, false, 60, (frame + 1) / 60., {1, 576, 51200});
    emit(touch);
}
