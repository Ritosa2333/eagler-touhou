cmake_minimum_required(VERSION 3.27)
project(th16_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
include(CTest)
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

# 与 Web / WASI 构建同一组语义开关：-O2、-ffp-contract=off、禁用异常与 RTTI、char 按有符号，
# 原生 x64 / arm64 与浏览器因此逐位一致。
function(th16_configure target)
    eagler_configure_native_compiler(${target})
    if(NOT MSVC)
        target_compile_options(${target} PRIVATE -O2 -fsigned-char -fno-exceptions -fno-rtti)
    endif()
endfunction()

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
add_library(th16_runtime STATIC ${game_sources})
target_include_directories(th16_runtime PUBLIC web/cpp)
target_compile_definitions(th16_runtime PUBLIC TH_NATIVE_PLATFORM=1 TH_ENABLE_THPRAC=0 NOMINMAX WIN32_LEAN_AND_MEAN)
th16_configure(th16_runtime)

if(EAGLER_BUILD_SDL_HOST)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf 3.2 CONFIG REQUIRED)
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/sdl/*.cpp)
    list(FILTER host_sources EXCLUDE REGEX "/BrowserRuntime[.]cpp$")
    add_executable(th16 desktop/Main.cpp portable/sdl/Renderer.cpp ${host_sources})
    target_include_directories(th16 PRIVATE web/cpp ../../common/include)
    target_compile_definitions(th16 PRIVATE TH16_HAS_SDL=1 TH16_HAS_TTF=1 TH_SDL3=1)
    target_link_libraries(th16 PRIVATE th16_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf)
    eagler_link_native_gles(th16 TH16_GLES)
    th16_configure(th16)
    eagler_install_native_runtime(th16)

    include("tests/native/AudioDeviceTest.cmake")
    th16_add_audio_device_test(th16)
endif()

if(BUILD_TESTING)
    include("tests/native/CoreTests.cmake")
endif()
