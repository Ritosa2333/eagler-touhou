cmake_minimum_required(VERSION 3.27)
project(eagler_android LANGUAGES C CXX)

if(NOT ANDROID)
    message(FATAL_ERROR "Use the Android NDK toolchain")
endif()
set(EAGLER_ANDROID_PORT th10 CACHE STRING "Native game to package")
set(android_ports "${EAGLER_ANDROID_PORT}")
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
    if(th11 IN_LIST android_ports OR th15 IN_LIST android_ports)
        find_program(EAGLER_NODE_EXECUTABLE NAMES node REQUIRED)
        execute_process(
            COMMAND "${EAGLER_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/../tools/cp932.mjs"
                "${EAGLER_ANDROID_ASSET_DIR}/cp932.bin"
            COMMAND_ERROR_IS_FATAL ANY)
    endif()
    if(th10 IN_LIST android_ports)
        configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../../ports/th10/web/cpp/rebuild/third_party/fast_float.LICENSE" "${EAGLER_ANDROID_ASSET_DIR}/licenses/fast_float.txt" COPYONLY)
    endif()
    if(th12 IN_LIST android_ports)
        configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../../ports/th12/src/native-tables.bin"
            "${EAGLER_ANDROID_ASSET_DIR}/native-th12-tables.bin" COPYONLY)
    endif()
    configure_file("${sdl_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3_ttf.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/freetype/docs/FTL.TXT"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/FreeType.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/harfbuzz/COPYING"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/HarfBuzz.txt" COPYONLY)
endif()

foreach(port IN LISTS android_ports)
    if(NOT port MATCHES "^th(10|11|12|15)$")
        message(FATAL_ERROR "Unknown Android game: ${port}")
    endif()
    if(port STREQUAL "th12")
        set(TH12_BUILD_SDL_HOST ON)
        set(TH12_ENABLE_THPRAC ON)
    endif()
    add_subdirectory("../../ports/${port}" "game/${port}")
    if(port STREQUAL "th12")
        target_include_directories(th12_sdl_host PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
        target_compile_definitions(th12_sdl_host PRIVATE EAGLER_NATIVE_TOUCH=1)
        target_link_libraries(th12_sdl_host PRIVATE nlohmann_json::nlohmann_json)
        target_link_libraries(th12 PRIVATE GLESv3)
    endif()
    target_sources(${port} PRIVATE
        "${CMAKE_CURRENT_SOURCE_DIR}/../src/input/NativeTouch.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/../src/input/TouchPanels.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/TouchHost.cpp"
        "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/imgui/backends/imgui_impl_opengl3.cpp")
    target_include_directories(${port} PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "../third_party/imgui/backends")
    target_compile_definitions(${port} PRIVATE EAGLER_NATIVE_TOUCH=1 IMGUI_IMPL_OPENGL_ES3)
    target_link_libraries(${port} PRIVATE nlohmann_json::nlohmann_json)
endforeach()
