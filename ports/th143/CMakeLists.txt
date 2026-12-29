cmake_minimum_required(VERSION 3.27)
project(th143 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(../../common/cmake/SdlCallbackRuntime.cmake)
include(FetchContent)
# Only the engine is needed. Never link quickjs-libc, its script/file loader
# or shell. Use the same sources for Windows and Android.
FetchContent_Declare(th143_qjs
    URL https://codeload.github.com/quickjs-ng/quickjs/tar.gz/refs/tags/v0.12.1
    URL_HASH SHA256=c2c54b76ca2f52ffea49658a61c5111449cfe0f94e62510bd3bd7a12e2e18884
    SOURCE_SUBDIR engine_only)
FetchContent_MakeAvailable(th143_qjs)
add_library(th143_js STATIC
    "${th143_qjs_SOURCE_DIR}/dtoa.c" "${th143_qjs_SOURCE_DIR}/libregexp.c"
    "${th143_qjs_SOURCE_DIR}/libunicode.c" "${th143_qjs_SOURCE_DIR}/quickjs.c")
set_target_properties(th143_js PROPERTIES POSITION_INDEPENDENT_CODE ON)
target_compile_definitions(th143_js PRIVATE _GNU_SOURCE WIN32_LEAN_AND_MEAN)
target_include_directories(th143_js PUBLIC "${th143_qjs_SOURCE_DIR}")
find_package(Threads REQUIRED)
target_link_libraries(th143_js PUBLIC Threads::Threads ${CMAKE_DL_LIBS})

# A closed list in dependency order. Never load a module from the managed
# game directory. Reconfigure when a shared Web decoder changes.
set(modules "")
foreach(module IN ITEMS original-code stage-data story-data archive scene-loader
                        replay-codec score-codec score-store replay-store
                        native-text story-text nickname-text achievement-text
                        host-motion scene-preview-store native-sounds native-resources)
    set(source "${CMAKE_CURRENT_SOURCE_DIR}/web/${module}.mjs")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${source}")
    file(READ "${source}" script)
    string(APPEND modules "{\"${module}.mjs\", R\"TH143(${script})TH143\"},\n")
endforeach()
file(CONFIGURE OUTPUT Modules.inc CONTENT "@modules@" @ONLY)

eagler_add_callback_runtime(th143 runtime SOURCES
    cpp/core/BootRuntime.cpp cpp/native/SdlMain.cpp cpp/native/Save.cpp
    cpp/native/Resources.cpp cpp/native/Renderer.cpp
    ../../common/third_party/stb_vorbis/stb_vorbis.c)
target_include_directories(th143 PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
target_link_libraries(th143 PRIVATE th143_js nlohmann_json::nlohmann_json)
if(ANDROID)
    set_property(TARGET th143 APPEND PROPERTY EAGLER_ANDROID_LICENSES
        "${CMAKE_CURRENT_SOURCE_DIR}/cpp/native/QuickJS-NG.LICENSE")
else()
    install(FILES cpp/native/QuickJS-NG.LICENSE DESTINATION licenses COMPONENT NativeRuntime)
endif()
