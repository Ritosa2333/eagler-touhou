#pragma once

// Define STB_VORBIS_HEADER_ONLY when linking the C implementation separately.
// TH07 includes the implementation after miniaudio in its mixer translation unit.
#include "../../../third_party/stb_vorbis/stb_vorbis.c"
