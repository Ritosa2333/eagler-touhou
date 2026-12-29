cmake_minimum_required(VERSION 3.27)
project(windows_runtime_delivery LANGUAGES CXX)
include("../../cmake/NativeRuntime.cmake")
find_package(SDL3 3.2 CONFIG REQUIRED)
enable_testing()

# A different SDK precedes SDL in the search directories and ships a stale
# namesake. Use a valid PE for it and for the two unused graphics libraries.
file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/stub.cpp" "extern \"C\" __declspec(dllexport) void stub() {}\n")
add_library(sibling SHARED "${CMAKE_CURRENT_BINARY_DIR}/stub.cpp")
set(EAGLER_NATIVE_GLES_RUNTIME_DIR "${CMAKE_CURRENT_BINARY_DIR}/graphics")
add_custom_command(TARGET sibling POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${EAGLER_NATIVE_GLES_RUNTIME_DIR}"
    COMMAND "${CMAKE_COMMAND}" -E copy "$<TARGET_FILE:sibling>" "${EAGLER_NATIVE_GLES_RUNTIME_DIR}/libEGL.dll"
    COMMAND "${CMAKE_COMMAND}" -E copy "$<TARGET_FILE:sibling>" "${EAGLER_NATIVE_GLES_RUNTIME_DIR}/libGLESv2.dll"
    COMMAND "${CMAKE_COMMAND}" -E copy "$<TARGET_FILE:sibling>" "$<TARGET_FILE_DIR:sibling>/SDL3.dll"
    VERBATIM)

add_executable(sample ../windows-sdl-lifetime-test.cpp)
target_link_libraries(sample PRIVATE sibling SDL3::SDL3)
eagler_install_native_runtime(sample NO_STANDALONE)

set(package "${CMAKE_CURRENT_BINARY_DIR}/installed")
add_test(NAME install-runtime COMMAND "${CMAKE_COMMAND}" --install "${CMAKE_CURRENT_BINARY_DIR}"
    --config "$<CONFIG>" --component NativeRuntime --prefix "${package}")
set_tests_properties(install-runtime PROPERTIES FIXTURES_SETUP installed)
add_test(NAME sdk-identity COMMAND "${CMAKE_COMMAND}" -E compare_files
    "$<TARGET_FILE:SDL3::SDL3>" "${package}/bin/SDL3.dll")
add_test(NAME hotplug-lifetime COMMAND "${package}/bin/$<TARGET_FILE_NAME:sample>")
set_tests_properties(sdk-identity hotplug-lifetime PROPERTIES FIXTURES_REQUIRED installed)
