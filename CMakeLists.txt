cmake_minimum_required(VERSION 3.20)
project(th128 LANGUAGES CXX)

include(portable/NativeCore.cmake)
th128_add_core(th128_runtime "${CMAKE_CURRENT_SOURCE_DIR}")

option(TH128_BUILD_SDL_HOST "Build the native SDL3 application" ${EAGLER_BUILD_SDL_HOST})
if(ANDROID AND TARGET SDL3::SDL3)
    set(TH128_BUILD_SDL_HOST ON)
endif()
if(TH128_BUILD_SDL_HOST)
    enable_language(C)
    include(portable/sdl/Host.cmake)
endif()

if(BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING)
    include(../../tests/th128/core.cmake)
endif()
