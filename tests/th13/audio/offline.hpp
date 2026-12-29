#pragma once
#include <string>

namespace th13::sdl { class AudioDevice; }
namespace th13test {
bool load_effects(th13::sdl::AudioDevice&, const std::string& root);
bool load_music(th13::sdl::AudioDevice&, const std::string& root, const std::string& archive);
}
