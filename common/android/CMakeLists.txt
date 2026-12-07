cmake_minimum_required(VERSION 3.27)
project(eagler_android LANGUAGES C CXX)
option(EAGLER_ANDROID_SWAPPY_EXPERIMENT "Enable experimental Android frame pacing" OFF)

if(NOT ANDROID)
    message(FATAL_ERROR "Use the Android NDK toolchain")
endif()
set(EAGLER_ANDROID_PORT th10 CACHE STRING "Native game to package")
if(NOT EAGLER_ANDROID_PORT STREQUAL "th10")
    message(FATAL_ERROR "Android host integration is currently available for th10")
endif()
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_JOB_POOLS "compile=2;link=1")
set(CMAKE_JOB_POOL_COMPILE compile)
set(CMAKE_JOB_POOL_LINK link)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)

include(FetchContent)
# SDL_ttf's pinned submodules contain paths beyond the legacy Windows limit.
# This affects only child Git commands during this configure process.
if(CMAKE_HOST_WIN32)
    set(git_config_count "$ENV{GIT_CONFIG_COUNT}")
    if(NOT git_config_count)
        set(git_config_count 0)
    endif()
    set(ENV{GIT_CONFIG_KEY_${git_config_count}} core.longpaths)
    set(ENV{GIT_CONFIG_VALUE_${git_config_count}} true)
    math(EXPR git_config_count "${git_config_count} + 1")
    set(ENV{GIT_CONFIG_COUNT} "${git_config_count}")
endif()
set(FETCHCONTENT_UPDATES_DISCONNECTED ON)
set(SDL_SHARED ON CACHE BOOL "" FORCE)
set(SDL_STATIC OFF CACHE BOOL "" FORCE)
set(SDL_TEST_LIBRARY OFF CACHE BOOL "" FORCE)
set(SDL_TESTS OFF CACHE BOOL "" FORCE)
set(SDL_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SDL_DISABLE_INSTALL ON CACHE BOOL "" FORCE)
FetchContent_Declare(SDL
    URL https://github.com/libsdl-org/SDL/releases/download/release-3.4.12/SDL3-3.4.12.tar.gz
    URL_HASH SHA256=f07b958a9ac5020fb7a44cadb957f658b2149c3c8abb4f63145fac9303249db7
    BINARY_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL"
    SUBBUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL-populate")
FetchContent_MakeAvailable(SDL)

set(BUILD_SHARED_LIBS OFF)
set(SDLTTF_VENDORED ON CACHE BOOL "" FORCE)
set(SDLTTF_PLUTOSVG OFF CACHE BOOL "" FORCE)
set(SDLTTF_SAMPLES OFF CACHE BOOL "" FORCE)
set(SDLTTF_INSTALL OFF CACHE BOOL "" FORCE)
FetchContent_Declare(SDL_ttf
    GIT_REPOSITORY https://github.com/libsdl-org/SDL_ttf.git
    GIT_TAG a1ce3670aec736ecbf0936c43f2f0cc53aa61e5b
    GIT_SUBMODULES external/freetype external/harfbuzz
    BINARY_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_ttf"
    SUBBUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_ttf-populate")
FetchContent_MakeAvailable(SDL_ttf)

set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
FetchContent_Declare(json
    URL https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz
    URL_HASH SHA256=42f6e95cad6ec532fd372391373363b62a14af6d771056dbfc86160e6dfff7aa)
FetchContent_MakeAvailable(json)

if(EAGLER_ANDROID_ASSET_DIR)
    configure_file("${json_SOURCE_DIR}/LICENSE.MIT" "${EAGLER_ANDROID_ASSET_DIR}/licenses/json.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../third_party/imgui/LICENSE.txt" "${EAGLER_ANDROID_ASSET_DIR}/licenses/ImGui.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../../ports/th10/web/cpp/rebuild/third_party/fast_float.LICENSE" "${EAGLER_ANDROID_ASSET_DIR}/licenses/fast_float.txt" COPYONLY)
    configure_file("${sdl_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3_ttf.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/freetype/docs/FTL.TXT"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/FreeType.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/harfbuzz/COPYING"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/HarfBuzz.txt" COPYONLY)
endif()

add_subdirectory("../../ports/${EAGLER_ANDROID_PORT}" game)

target_sources(th10 PRIVATE "../src/input/NativeTouch.cpp" "../src/input/TouchPanels.cpp" "TouchHost.cpp" "AndroidFramePacing.cpp"
    "../third_party/imgui/backends/imgui_impl_opengl3.cpp")
target_include_directories(th10 PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "../third_party/imgui/backends")
target_compile_definitions(th10 PRIVATE EAGLER_NATIVE_TOUCH=1 IMGUI_IMPL_OPENGL_ES3)
target_link_libraries(th10 PRIVATE nlohmann_json::nlohmann_json)

if(EAGLER_ANDROID_SWAPPY_EXPERIMENT)
    FetchContent_Declare(eagler_swappy
        URL https://dl.google.com/dl/android/maven2/androidx/games/games-frame-pacing/2.1.3/games-frame-pacing-2.1.3.aar
        URL_HASH SHA256=a9f83e0cf47d694ed2cea0ae995d5cf7411060d9d4b680610430d03d6b20ea27
        DOWNLOAD_NAME games-frame-pacing-2.1.3.zip)
    FetchContent_MakeAvailable(eagler_swappy)
    add_library(eagler_swappy_sdk STATIC IMPORTED)
    set_target_properties(eagler_swappy_sdk PROPERTIES
        IMPORTED_LOCATION "${eagler_swappy_SOURCE_DIR}/prefab/modules/swappy_static/libs/android.${ANDROID_ABI}/libswappy_static.a"
        INTERFACE_INCLUDE_DIRECTORIES "${eagler_swappy_SOURCE_DIR}/prefab/modules/swappy_static/include")
    target_compile_definitions(th10 PRIVATE EAGLER_ANDROID_SWAPPY=1)
    target_link_libraries(th10 PRIVATE eagler_swappy_sdk EGL android dl log)
endif()
