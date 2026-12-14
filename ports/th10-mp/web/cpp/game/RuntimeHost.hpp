#pragma once
#include "Types.hpp"
#include <vector>

namespace th10::RuntimeHost {
// Virtual paths are resolved by the host's mounted content directory.
bool ReadFile(const char* path,std::vector<u8>& out);
void Log(const char* format,...);
}
