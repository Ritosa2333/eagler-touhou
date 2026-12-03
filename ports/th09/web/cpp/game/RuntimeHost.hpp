#pragma once
#include "Types.hpp"
#include <vector>

namespace th09::RuntimeHost {
// Content files use rooted virtual paths resolved by the active host.
bool ReadFile(const char* path,std::vector<u8>& out);
void Log(const char* format,...);
}
