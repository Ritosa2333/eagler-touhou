cmake_minimum_required(VERSION 3.27)
project(th15_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use web/scripts/build-sdl-application.mjs for the Web runtime.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
find_package(Threads REQUIRED)

include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(TH15_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
if(TH15_LIBDATACHANNEL_SOURCE)
    set(NO_MEDIA ON CACHE BOOL "Build WebRTC data channels only")
    set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
    set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build a static WebRTC library")
    add_subdirectory("${TH15_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        add_subdirectory("${TH15_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    endif()
endif()
if(NOT TARGET nlohmann_json::nlohmann_json)
    find_package(nlohmann_json CONFIG REQUIRED)
endif()

set(EAGLER_COMMON_NATIVE_WEBRTC ON)
set(EAGLER_COMMON_NATIVE_ROOM ON)
set(EAGLER_COMMON_NATIVE_RUNTIME ON)
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)

set(cpp web/cpp)
file(GLOB_RECURSE runtime_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp" "${cpp}/sdl/*.cpp" "${cpp}/multiplayer/*.cpp")
add_executable(th15-mp desktop/Main.cpp portable/sdl/Renderer.cpp ${runtime_sources})
target_compile_definitions(th15-mp PRIVATE
    TH15_MULTIPLAYER=1 TH15_NATIVE_ROOM=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH_ENABLE_THPRAC=0 TH15_DEVELOPMENT_HARNESS=0 TH15_PRESENTATION_LAB=0
    NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th15-mp PRIVATE "${cpp}" "${cpp}/multiplayer")
target_link_libraries(th15-mp PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads
    eagler::native_peer_transport eagler::session_channel eagler::input_replay nlohmann_json::nlohmann_json)
eagler_link_native_gles(th15-mp TH15_GLES)
eagler_configure_native_compiler(th15-mp)
eagler_configure_native_identity(th15-mp desktop/Main.cpp th15mp)

eagler_install_native_runtime(th15-mp)
