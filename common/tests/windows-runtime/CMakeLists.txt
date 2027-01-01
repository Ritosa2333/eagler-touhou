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
set(EAGLER_NATIVE_RUNTIME_DIRS "$<TARGET_FILE_DIR:wide>")
eagler_install_native_runtime(sample NO_STANDALONE)

set(package "${CMAKE_CURRENT_BINARY_DIR}/installed")
add_test(NAME install-runtime COMMAND "${CMAKE_COMMAND}" --install "${CMAKE_CURRENT_BINARY_DIR}"
    --config "$<CONFIG>" --component NativeRuntime --prefix "${package}")
set_tests_properties(install-runtime PROPERTIES FIXTURES_SETUP installed)
add_test(NAME sdk-identity COMMAND "${CMAKE_COMMAND}" -E compare_files
    "$<TARGET_FILE:SDL3::SDL3>" "${package}/bin/SDL3.dll")
add_test(NAME hotplug-lifetime COMMAND "${package}/bin/$<TARGET_FILE_NAME:sample>")
set_tests_properties(sdk-identity hotplug-lifetime PROPERTIES FIXTURES_REQUIRED installed)

# Build a real PE import from the graphics entry point to Gallium. The
# validator is opened by name, so an import-only scan cannot discover it.
foreach(encoding IN ITEMS ansi wide)
    set(name "\"DxIl.DLL\"")
    if(encoding STREQUAL wide)
        set(name "L${name}")
    endif()
    file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/${encoding}.cpp"
        "extern \"C\" __declspec(dllexport) const void* loader() { return ${name}; }\n")
    add_library(${encoding} SHARED "${CMAKE_CURRENT_BINARY_DIR}/${encoding}.cpp")
    set_target_properties(${encoding} PROPERTIES PREFIX "" OUTPUT_NAME libgallium_wgl
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/${encoding}"
        ARCHIVE_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/${encoding}")
endforeach()
file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/egl.cpp"
    "extern \"C\" __declspec(dllimport) const void* loader();\n"
    "extern \"C\" __declspec(dllexport) const void* display() { return loader(); }\n")
add_library(egl SHARED "${CMAKE_CURRENT_BINARY_DIR}/egl.cpp")
target_link_libraries(egl PRIVATE ansi)
add_dependencies(sample egl wide)

add_test(NAME mesa-delivery COMMAND "${CMAKE_COMMAND}"
    "-Dconfig=$<CONFIG>" "-Dgraphics=${EAGLER_NATIVE_GLES_RUNTIME_DIR}"
    "-Dplain=$<TARGET_FILE:sibling>" "-Dentry=$<TARGET_FILE:egl>"
    "-Dansi=$<TARGET_FILE:ansi>" "-Dwide=$<TARGET_FILE:wide>"
    -P "${CMAKE_CURRENT_SOURCE_DIR}/mesa-delivery.cmake")
set_tests_properties(mesa-delivery PROPERTIES FIXTURES_REQUIRED installed)
