#pragma once

#include "ecl-fixture.hpp"
#include "runtime/WorldExports.cpp"

#include <fstream>
#include <iostream>
#include <iterator>
#include <string_view>

namespace world_fixture {

// Use the actual World owners and ABI even when the scenario only needs
// a frame-zero state. The tiny script keeps unrelated stage events idle.
inline void start(std::string_view name, int rank, unsigned seed) {
    const auto script = ecl_fixture::loopingProgram();
    th128_world_reset();
    if (!th128_world_load(name.data(), name.size(), script.data(), script.size())
        || !th128_world_start(name.data(), name.size(), rank, seed))
        throw std::runtime_error(th128_world_error());
}

inline ecl_fixture::Bytes read(const char* path, std::size_t expected) {
    std::ifstream input(path, std::ios::binary);
    ecl_fixture::Bytes bytes{std::istreambuf_iterator<char>(input), {}};
    if (bytes.size() != expected)
        throw std::runtime_error(std::string("missing or unexpected fixture size for ") + path);
    return bytes;
}

} // namespace world_fixture
