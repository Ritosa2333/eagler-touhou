#pragma once
#include "Types.hpp"
#include <vector>

namespace th08::RuntimeHost {
// Virtual files are resolved through the host's mounted content directory.
bool ReadFile(const char* path,std::vector<u8>& out);
void Log(const char* format,...);
}
