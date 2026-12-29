# The title and world own their original state and draw records in th128_runtime.
# This target owns the process and platform devices only.
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler sources")
include("${EAGLER_COMMON_ROOT}/cmake/NativeCompiler.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeGles.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeJson.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeOverlay.cmake")
include("${EAGLER_COMMON_ROOT}/cmake/NativeRuntime.cmake")
if(NOT TARGET SDL3::SDL3)
    find_package(SDL3 CONFIG REQUIRED)
endif()

add_library(th128_sdl STATIC portable/sdl/MainSettings.cpp portable/sdl/StageSession.cpp portable/sdl/TitleRenderer.cpp portable/sdl/TitleSession.cpp
    "${EAGLER_COMMON_ROOT}/src/io/Tha1Archive.cpp")
target_include_directories(th128_sdl PUBLIC portable/sdl "${EAGLER_COMMON_ROOT}/include")
target_link_libraries(th128_sdl PUBLIC th128_runtime SDL3::SDL3 PRIVATE nlohmann_json::nlohmann_json)
set_target_properties(th128_sdl PROPERTIES POSITION_INDEPENDENT_CODE ON)
eagler_configure_native_compiler(th128_sdl)
eagler_link_native_gles(th128_sdl TH128_GLES)
eagler_add_native_overlay(th128_sdl)

set(TH128_LICENSES
    "${CMAKE_CURRENT_SOURCE_DIR}/NOTICE.md"
    "${CMAKE_CURRENT_SOURCE_DIR}/licenses/EAGLER-TOUCH-NOTICE.md"
    "${CMAKE_CURRENT_SOURCE_DIR}/licenses/eagler-touhou-launcher-GPL-3.0.txt"
    "${CMAKE_CURRENT_SOURCE_DIR}/licenses/eagler-touhou-th12-MIT.txt"
    "${CMAKE_CURRENT_SOURCE_DIR}/licenses/kikones34-MIT.txt")
if(ANDROID)
    add_library(th128 SHARED portable/sdl/Main.cpp)
    set_target_properties(th128 PROPERTIES EAGLER_ANDROID_LICENSES "${TH128_LICENSES}")
    target_link_libraries(th128 PRIVATE EGL)
else()
    add_executable(th128 portable/sdl/Main.cpp)
endif()
target_link_libraries(th128 PRIVATE th128_sdl)
eagler_configure_native_compiler(th128)
# The receipt reads the host's declared standard, not the core's transitive features.
set_property(TARGET th128 th128_sdl PROPERTY CXX_STANDARD 20)
target_compile_definitions(th128 PRIVATE EAGLER_NATIVE_TOUCH=1)
if(NOT ANDROID)
    eagler_configure_native_receipt(th128 th128)
    eagler_install_native_runtime(th128 FONTS)
    install(FILES ${TH128_LICENSES} DESTINATION bin/licenses COMPONENT NativeRuntime)
endif()

if(BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING)
    set(TH128_TEST_ARCHIVE "" CACHE FILEPATH "Locally supplied TH128 DATA for the SDL integration test")
    if(TH128_TEST_ARCHIVE)
        add_executable(th128_session_test ../../tests/th128/native-title.cpp)
        target_link_libraries(th128_session_test PRIVATE th128_sdl nlohmann_json::nlohmann_json)
        add_test(NAME th128_title COMMAND th128_session_test "${TH128_TEST_ARCHIVE}" "${CMAKE_CURRENT_BINARY_DIR}/test-saves")
        set_tests_properties(th128_title PROPERTIES ENVIRONMENT
            "EAGLER_BGM_VOLUME=;EAGLER_SFX_VOLUME=;EAGLER_VOLUME_GLOBAL=")
    endif()
endif()
