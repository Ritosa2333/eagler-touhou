cmake_minimum_required(VERSION 3.27)
project(th20 LANGUAGES C CXX)

set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler sources")
include("${EAGLER_COMMON_ROOT}/cmake/NativeGles.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeOverlay.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeRuntime.cmake")
include(portable/native/Core.cmake)
if(NOT TARGET SDL3::SDL3)
    find_package(SDL3 CONFIG REQUIRED)
endif()

set(notices "${CMAKE_CURRENT_SOURCE_DIR}/portable/sdl/third_party/miniaudio.LICENSE"
            "${CMAKE_CURRENT_SOURCE_DIR}/portable/native/SIMDe.LICENSE")
if(ANDROID)
    add_library(th20 SHARED portable/native/Main.cpp)
    set_target_properties(th20 PROPERTIES EAGLER_ANDROID_LICENSES "${notices}")
    # Android's SDL_ttf publishes FreeType for all games. Linking its
    # static dependency here would duplicate both FreeType and HarfBuzz.
    target_include_directories(th20 PRIVATE "$<TARGET_PROPERTY:Freetype::Freetype,INTERFACE_INCLUDE_DIRECTORIES>")
    target_link_libraries(th20 PRIVATE EGL SDL3_ttf::SDL3_ttf)
else()
    add_executable(th20 portable/native/Main.cpp)
endif()
target_sources(th20 PRIVATE portable/native/Trap.c portable/native/Devices.cpp portable/native/Graphics.cpp
    portable/native/Files.cpp portable/native/System.cpp web/cpp/sdl/FontHost.cpp)
target_link_libraries(th20 PRIVATE th20_core SDL3::SDL3)
target_include_directories(th20 PRIVATE "${EAGLER_COMMON_ROOT}/include" portable/native "${WASM_RT_SOURCE}")
set_target_properties(th20 PROPERTIES CXX_STANDARD 20 CXX_STANDARD_REQUIRED ON)
target_compile_definitions(th20 PRIVATE TH20_NATIVE_HOST=1)
eagler_link_native_gles(th20 TH20_GLES)
eagler_add_native_overlay(th20)
if(NOT ANDROID)
    # compile_features leaves CXX_STANDARD unset when C++20 is already the
    # compiler default. The desktop installation receipt needs that number.
    if(NOT CMAKE_CXX_STANDARD)
        set_property(TARGET th20 PROPERTY CXX_STANDARD 20)
    endif()
    eagler_configure_native_receipt(th20 th20)
    eagler_install_native_runtime(th20 FONTS)
    install(FILES ${notices} "${EAGLER_WABT_LICENSE}" DESTINATION bin/licenses COMPONENT NativeRuntime)
endif()
