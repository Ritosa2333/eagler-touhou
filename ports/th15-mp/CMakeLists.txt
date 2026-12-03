cmake_minimum_required(VERSION 3.27)
project(th15_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use web/scripts/build-sdl-application.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

set(cpp web/cpp)
file(GLOB_RECURSE game_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp")
file(GLOB_RECURSE multiplayer_sources CONFIGURE_DEPENDS "${cpp}/multiplayer/*.cpp")
# Actual peer transport and spectator stage entry are application adapters.
set(host_multiplayer_sources
    ${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/multiplayer/NetplayRuntime.cpp
    ${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/multiplayer/SpectatorReplayStart.cpp)
list(REMOVE_ITEM multiplayer_sources ${host_multiplayer_sources})

add_library(th15_runtime STATIC ${game_sources} ${multiplayer_sources})
target_include_directories(th15_runtime PUBLIC "${cpp}/game" "${cpp}/multiplayer")
target_compile_definitions(th15_runtime PUBLIC
    TH15_MULTIPLAYER=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH_ENABLE_THPRAC=0 TH15_DEVELOPMENT_HARNESS=0 TH15_PRESENTATION_LAB=0
    NOMINMAX WIN32_LEAN_AND_MEAN)
eagler_configure_native_compiler(th15_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th15_runtime PUBLIC -fsigned-char)
endif()

if(EAGLER_BUILD_SDL_HOST)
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
endif()
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)
target_link_libraries(th15_runtime PUBLIC eagler::netplay_headers PRIVATE eagler::input_replay)

if(EAGLER_BUILD_SDL_HOST)
    file(GLOB_RECURSE host_sources CONFIGURE_DEPENDS "${cpp}/sdl/*.cpp")
    add_executable(th15-mp desktop/Main.cpp portable/sdl/Renderer.cpp ${host_sources} ${host_multiplayer_sources})
    target_compile_definitions(th15-mp PRIVATE TH15_NATIVE_ROOM=1)
    target_include_directories(th15-mp PRIVATE "${cpp}")
    target_link_libraries(th15-mp PRIVATE th15_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads
        eagler::native_peer_transport eagler::session_channel nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th15-mp TH15_GLES)
    eagler_configure_native_compiler(th15-mp)
    eagler_configure_native_identity(th15-mp desktop/Main.cpp th15mp)
    eagler_install_native_runtime(th15-mp)
endif()

include(CTest)
if(BUILD_TESTING)
    add_executable(th15-localization-test tests/native/localization.cpp)
    target_link_libraries(th15-localization-test PRIVATE th15_runtime)
    eagler_configure_native_compiler(th15-localization-test)
    add_test(NAME th15-localization COMMAND th15-localization-test)
endif()
