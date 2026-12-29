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
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    if(NOT TARGET SDL3_ttf::SDL3_ttf)
        find_package(SDL3_ttf 3.2 CONFIG REQUIRED)
    endif()
    include("../../common/cmake/NativeJson.cmake")
    include("../../common/cmake/NativeOverlay.cmake")
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/sdl/*.cpp)
    list(FILTER host_sources EXCLUDE REGEX "/BrowserRuntime[.]cpp$")
    if(ANDROID)
        add_library(th16 SHARED)
        set_property(TARGET th16 PROPERTY EAGLER_ANDROID_LICENSES
            "${CMAKE_CURRENT_SOURCE_DIR}/portable/sdl/third_party/miniaudio.LICENSE")
    else()
        add_executable(th16)
    endif()
    eagler_add_native_overlay(th16)
    target_sources(th16 PRIVATE desktop/Main.cpp portable/sdl/Renderer.cpp ${host_sources})
    target_include_directories(th16 PRIVATE web/cpp ../../common/include)
    target_compile_definitions(th16 PRIVATE TH16_HAS_SDL=1 TH16_HAS_TTF=1 TH_SDL3=1)
    target_link_libraries(th16 PRIVATE th16_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th16 TH16_GLES)
    # The desktop overlay parses the launch profile with exceptions enabled.
    # Only game code and the renderer use the Web compiler restrictions.
    eagler_configure_native_compiler(th16)
    if(NOT MSVC)
        set_property(SOURCE portable/sdl/Renderer.cpp ${host_sources}
            APPEND PROPERTY COMPILE_OPTIONS -O2 -fsigned-char -fno-exceptions -fno-rtti)
    endif()
    if(NOT ANDROID)
        eagler_install_native_runtime(th16 FONTS)
    endif()

    include("tests/native/AudioDeviceTest.cmake")
    th16_add_audio_device_test(th16)
endif()

if(BUILD_TESTING)
    include("tests/native/CoreTests.cmake")
endif()

if(BUILD_TESTING AND TARGET th16 AND NOT ANDROID)
    set(TH16_TEST_ARCHIVE "" CACHE FILEPATH "Optional local th16.dat for the native launcher replay test")
    set(test_dir "${CMAKE_CURRENT_SOURCE_DIR}/../../tests/th16")
    add_executable(th16-launcher-font "${test_dir}/launcher-font.cpp")
    target_include_directories(th16-launcher-font PRIVATE desktop web/cpp ../../common/include)
    target_link_libraries(th16-launcher-font PRIVATE SDL3::SDL3 nlohmann_json::nlohmann_json)
    eagler_configure_native_compiler(th16-launcher-font)
    if(TH16_TEST_ARCHIVE)
        add_executable(th16-launcher-replay "${test_dir}/launcher-replay.cpp")
        target_link_libraries(th16-launcher-replay PRIVATE th16_runtime)
        th16_configure(th16-launcher-replay)
        set(generator "-DGENERATOR=$<TARGET_FILE:th16-launcher-replay>")
    endif()
    add_test(NAME th16-launcher COMMAND ${CMAKE_COMMAND} "-DGAME=$<TARGET_FILE:th16>"
        "-DEMULATOR=${CMAKE_CROSSCOMPILING_EMULATOR}"
        "-DCONTENT=${CMAKE_CURRENT_SOURCE_DIR}/../../common" "-DARCHIVE=${TH16_TEST_ARCHIVE}"
        "-DFONT_READER=$<TARGET_FILE:th16-launcher-font>" ${generator} -P "${test_dir}/launcher.cmake")
endif()
