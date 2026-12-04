#pragma once
#include "Types.hpp"
#include <vector>

namespace th09::rework_pofv {
// Changes the per-match copy of a retail resource. The archive and its cache stay shared.
bool apply(const char* name, std::vector<u8>& bytes);
}
