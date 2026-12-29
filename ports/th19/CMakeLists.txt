cmake_minimum_required(VERSION 3.27)
project(th19 LANGUAGES C CXX)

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
    set(TH19_TEST_ARCHIVE "" CACHE FILEPATH "Locally supplied TH19 DATA for the SDL integration test")
    if(TH19_TEST_ARCHIVE)
        add_executable(th19_session_test ../../tests/th19/native-session.cpp)
        target_link_libraries(th19_session_test PRIVATE th19_sdl OpenGL::GLES3)
        add_test(NAME th19_session COMMAND th19_session_test --archive "${TH19_TEST_ARCHIVE}"
            --content "${EAGLER_COMMON_ROOT}" --save "${CMAKE_CURRENT_BINARY_DIR}/test-saves" --no-music)
    endif()
endif()
