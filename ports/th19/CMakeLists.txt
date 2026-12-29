cmake_minimum_required(VERSION 3.27)
project(th19 LANGUAGES C CXX)
option(BUILD_TESTING "Build TH19 tests" OFF)

include(portable/sdl/Runtime.cmake)

if(ANDROID)
    add_library(th19 SHARED portable/sdl/Main.cpp)
    set_target_properties(th19 PROPERTIES EAGLER_ANDROID_LICENSES
        "${CMAKE_CURRENT_SOURCE_DIR}/portable/sdl/third_party/miniaudio.LICENSE")
    target_link_libraries(th19 PRIVATE EGL)
else()
    add_executable(th19 portable/sdl/Main.cpp)
endif()
target_link_libraries(th19 PRIVATE th19_sdl)
if(NOT ANDROID)
    eagler_install_native_runtime(th19 FONTS)
    install(FILES portable/sdl/third_party/miniaudio.LICENSE DESTINATION bin/licenses COMPONENT NativeRuntime)
endif()

include(CTest)
if(BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING)
    include("../../tests/th19/native.cmake")
endif()
