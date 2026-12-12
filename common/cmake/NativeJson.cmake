# Native touch and offline static language packs use the same pinned JSON library.
if(TARGET nlohmann_json::nlohmann_json)
    return()
endif()
# Android packages the pinned license from the source distribution.
if(NOT ANDROID)
    find_package(nlohmann_json 3.10 CONFIG QUIET)
    if(TARGET nlohmann_json::nlohmann_json)
        return()
    endif()
endif()
include(FetchContent)
set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
FetchContent_Declare(json
    URL https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz
    URL_HASH SHA256=42f6e95cad6ec532fd372391373363b62a14af6d771056dbfc86160e6dfff7aa)
FetchContent_MakeAvailable(json)
