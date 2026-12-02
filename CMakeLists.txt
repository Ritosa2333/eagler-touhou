cmake_minimum_required(VERSION 3.27)
project(th13_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the Web runtime build script for this product.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(TH13_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependency submodules")
if(TH13_LIBDATACHANNEL_SOURCE)
    set(NO_MEDIA ON CACHE BOOL "Build WebRTC data channels only")
    set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
    set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build a static WebRTC library")
    add_subdirectory("${TH13_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        add_subdirectory("${TH13_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    endif()
endif()
if(NOT TARGET nlohmann_json::nlohmann_json)
    find_package(nlohmann_json CONFIG REQUIRED)
endif()

set(EAGLER_COMMON_NATIVE_WEBRTC ON)
set(EAGLER_COMMON_NATIVE_ROOM ON)
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)

file(GLOB runtime_sources CONFIGURE_DEPENDS
    web/cpp/game/*.cpp web/cpp/multiplayer/*.cpp web/cpp/sdl/*.cpp)
list(FILTER runtime_sources EXCLUDE REGEX "/MultiplayerExports[.]cpp$")
add_executable(th13-mp desktop/Main.cpp portable/sdl/Renderer.cpp ${runtime_sources})
target_compile_definitions(th13-mp PRIVATE
    TH13_MULTIPLAYER=1 TH13_NATIVE_ROOM=1 TH_NATIVE_PLATFORM=1 TH_SDL3=1 NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th13-mp PRIVATE web/cpp web/cpp/multiplayer)
target_link_libraries(th13-mp PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf
    eagler::native_peer_transport eagler::session_channel eagler::input_replay nlohmann_json::nlohmann_json)
eagler_link_native_gles(th13-mp TH13_GLES)
eagler_configure_native_compiler(th13-mp)
eagler_install_native_runtime(th13-mp)
