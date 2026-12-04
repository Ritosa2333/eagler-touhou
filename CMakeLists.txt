cmake_minimum_required(VERSION 3.27)
project(th13_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the Web runtime build script for this product.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
include(CTest)
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
file(GLOB multiplayer_sources CONFIGURE_DEPENDS web/cpp/multiplayer/*.cpp)
list(FILTER multiplayer_sources EXCLUDE REGEX "/(NetplayRuntime|Session)[.]cpp$")
add_library(th13mp_runtime STATIC ${game_sources} ${multiplayer_sources})
target_include_directories(th13mp_runtime PUBLIC web/cpp web/cpp/game web/cpp/multiplayer ../../common/include)
target_compile_definitions(th13mp_runtime PUBLIC TH13_MULTIPLAYER=1 TH_NATIVE_PLATFORM=1 NOMINMAX WIN32_LEAN_AND_MEAN)
eagler_configure_native_compiler(th13mp_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th13mp_runtime PUBLIC -fsigned-char)
endif()

if(EAGLER_BUILD_SDL_HOST)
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
    set(EAGLER_COMMON_NATIVE_RUNTIME ON)
endif()
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)
target_link_libraries(th13mp_runtime PUBLIC eagler::session_channel eagler::input_replay)

if(EAGLER_BUILD_SDL_HOST)
    file(GLOB platform_sources CONFIGURE_DEPENDS web/cpp/sdl/*.cpp)
    list(FILTER platform_sources EXCLUDE REGEX "/MultiplayerExports[.]cpp$")
    add_executable(th13-mp desktop/Main.cpp portable/sdl/Renderer.cpp
        web/cpp/multiplayer/NetplayRuntime.cpp web/cpp/multiplayer/Session.cpp ${platform_sources})
    target_compile_definitions(th13-mp PRIVATE TH13_NATIVE_ROOM=1 TH_SDL3=1)
    target_link_libraries(th13-mp PRIVATE th13mp_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf
        eagler::native_peer_transport nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th13-mp TH13_GLES)
    eagler_configure_native_compiler(th13-mp)
    eagler_configure_native_identity(th13-mp desktop/Main.cpp th13mp)
    eagler_install_native_runtime(th13-mp)
endif()

if(BUILD_TESTING)
    foreach(spec
        "th13-mp-replay-recorder;tests/replay/replay_recorder_test.cpp"
        "th13-mp-replay-session;tests/replay/replay_session_test.cpp"
        "th13-mp-replay-entity-state;tests/replay/replay_entity_state_test.cpp"
        "th13-mp-frame-scheduler;tests/ui/frame_scheduler_test.cpp"
        "th13-mp-frame-rate-meter;tests/ui/frame_rate_meter_test.cpp"
    )
        list(GET spec 0 target)
        list(GET spec 1 source)
        add_executable(${target} ${source})
        target_link_libraries(${target} PRIVATE th13mp_runtime)
        eagler_configure_native_compiler(${target})
        add_test(NAME ${target} COMMAND ${target})
    endforeach()
endif()
