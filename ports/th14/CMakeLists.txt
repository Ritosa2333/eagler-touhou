cmake_minimum_required(VERSION 3.27)
project(th14_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
option(BUILD_TESTING "Build the game tests" OFF)
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

find_package(Threads REQUIRED)

set(runtime runtimes/th12)
set(cpp "${runtime}/th12_web/cpp")
file(GLOB game_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp")
add_library(th14_runtime STATIC ${game_sources})
target_compile_definitions(th14_runtime PUBLIC
    PORT_TITLE=14 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH14_CPP_BOOT_WORKER=1 TH14_CPP_STAGE_WORKER=1 TH14_CPP_STAGE_DECODE=1 TH14_CPP_STAGE_RESOURCE_HANDSHAKE=1
    NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th14_runtime PUBLIC "${cpp}" "../../common/include")
target_link_libraries(th14_runtime PUBLIC Threads::Threads)
eagler_configure_native_compiler(th14_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th14_runtime PUBLIC -fsigned-char)
elseif(MSVC)
    target_compile_options(th14_runtime PUBLIC "/FI${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/game/MsvcCompat.hpp")
endif()

if(EAGLER_BUILD_SDL_HOST)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf CONFIG REQUIRED)
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    file(GLOB platform_sources CONFIGURE_DEPENDS "${cpp}/sdl/*.cpp")
    add_executable(th14 desktop/Main.cpp desktop/Launch.cpp "${runtime}/portable/sdl/Renderer.cpp" ${platform_sources})
    target_link_libraries(th14 PRIVATE th14_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf)
    eagler_link_native_gles(th14 TH14_GLES)
    eagler_configure_native_compiler(th14)
    eagler_configure_native_receipt(th14 th14)
    eagler_install_native_runtime(th14 FONTS)
endif()

if(BUILD_TESTING)
    enable_testing()
    include("../../tests/th14/native.cmake")
endif()
