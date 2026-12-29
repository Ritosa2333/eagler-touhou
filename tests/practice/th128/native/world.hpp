#pragma once
#include "runtime/WorldExports.cpp"
#include "../../../gameplay/th128/ecl-fixture.hpp"
#include <fstream>
#include <iostream>

using namespace ecl_fixture;
static unsigned checks = 0, starts = 0;

extern "C" unsigned th128_host_capsule_next_serial() {
    static unsigned serial = 0;
    return ++serial;
}

void check(bool ok, const std::string& why) {
    require(ok, why);
    ++checks;
}

Bytes read(const std::string& path) {
    std::ifstream input(path, std::ios::binary);
    require(input.good(), "missing resource: " + path);
    return Bytes(std::istreambuf_iterator<char>(input), {});
}

// The scenarios exercise the actual resource loader with all authored ECL
// includes. A synthetic looping stage would skip the chapter and bank owners.
void fresh(const std::string& home) {
    th128_world_reset();
    check(!world->thpracChapter(), "reset must release practice ownership");
    std::ifstream list(home + "/files.txt");
    std::string name;
    check(list.good(), "missing exported ECL list");
    while (std::getline(list, name)) {
        const auto bytes = read(home + "/" + name);
        check(th128_world_load(name.data(), unsigned(name.size()), bytes.data(), unsigned(bytes.size())) == 1,
              th128_world_error());
    }
}

bool start(const char* name, int rank, unsigned seed = 34772) {
    ++starts;
    return th128_world_start(name, unsigned(std::strlen(name)), rank, seed) == 1;
}
