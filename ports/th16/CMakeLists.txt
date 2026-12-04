cmake_minimum_required(VERSION 3.27)
project(th16_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
include(CTest)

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

if(BUILD_TESTING)
    include("tests/native/CoreTests.cmake")
endif()
