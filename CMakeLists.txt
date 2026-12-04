cmake_minimum_required(VERSION 3.27)
project(th13_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
include(CTest)
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
add_library(th13_runtime STATIC ${game_sources})
target_include_directories(th13_runtime PUBLIC web/cpp web/cpp/game ../../common/include)
target_compile_definitions(th13_runtime PUBLIC TH_NATIVE_PLATFORM=1 NOMINMAX WIN32_LEAN_AND_MEAN)
eagler_configure_native_compiler(th13_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th13_runtime PUBLIC -fsigned-char)
endif()

if(EAGLER_BUILD_SDL_HOST)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf CONFIG REQUIRED)
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    file(GLOB platform_sources CONFIGURE_DEPENDS web/cpp/sdl/*.cpp)
    list(FILTER platform_sources EXCLUDE REGEX "/BrowserRuntime[.]cpp$")
    add_executable(th13 desktop/Main.cpp portable/sdl/Renderer.cpp ${platform_sources})
    target_compile_definitions(th13 PRIVATE TH_SDL3=1)
    target_link_libraries(th13 PRIVATE th13_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf)
    eagler_link_native_gles(th13 TH13_GLES)
    eagler_configure_native_compiler(th13)
    eagler_install_native_runtime(th13)
endif()

if(BUILD_TESTING)
    foreach(spec
        "th13-replay-recorder;tests/replay/replay_recorder_test.cpp"
        "th13-replay-session;tests/replay/replay_session_test.cpp"
        "th13-replay-entity-state;tests/replay/replay_entity_state_test.cpp"
        "th13-frame-scheduler;tests/ui/frame_scheduler_test.cpp"
        "th13-frame-rate-meter;tests/ui/frame_rate_meter_test.cpp"
    )
        list(GET spec 0 target)
        list(GET spec 1 source)
        add_executable(${target} ${source})
        target_link_libraries(${target} PRIVATE th13_runtime)
        eagler_configure_native_compiler(${target})
        add_test(NAME ${target} COMMAND ${target})
    endforeach()
endif()
