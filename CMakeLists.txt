cmake_minimum_required(VERSION 3.27)
project(th17_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use web/scripts/build-sdl-application.mjs for the Web runtime.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

file(GLOB_RECURSE runtime_sources CONFIGURE_DEPENDS "web/cpp/game/*.cpp" "web/cpp/sdl/*.cpp")
add_executable(th17 desktop/Main.cpp portable/sdl/Renderer.cpp ${runtime_sources})
target_compile_definitions(th17 PRIVATE TH_NATIVE_PLATFORM=1 TH_ENABLE_THPRAC=0
    TH17_DEVELOPMENT_HARNESS=0 NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th17 PRIVATE web/cpp ../../common/include)
target_link_libraries(th17 PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf)

eagler_link_native_gles(th17 TH17_GLES)
eagler_configure_native_compiler(th17)

eagler_install_native_runtime(th17)

include(CTest)
include("tests/native/AudioDeviceTest.cmake")
th17_add_audio_device_test(th17)
