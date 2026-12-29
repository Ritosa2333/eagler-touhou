cmake_minimum_required(VERSION 3.20)
project(eagler-overlay-probe LANGUAGES CXX)

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(Freetype REQUIRED)
find_path(JSON_INCLUDE nlohmann/json.hpp REQUIRED)
find_path(GLES_INCLUDE GLES3/gl3.h REQUIRED)
find_library(GLES_LIBRARY NAMES GLESv2 libGLESv2 REQUIRED)
get_filename_component(common "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
set(imgui "${common}/third_party/imgui")
set(backend "${imgui}/backends/imgui_impl_opengl3.cpp")
add_library(probe_imgui STATIC
    "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
    "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp" "${backend}")
target_compile_features(probe_imgui PUBLIC cxx_std_17)
target_compile_definitions(probe_imgui PUBLIC IMGUI_IMPL_OPENGL_ES3 IMGUI_DISABLE_WIN32_FUNCTIONS NOMINMAX WIN32_LEAN_AND_MEAN)
if(WIN32)
    # The Windows ANGLE headers gate GLES entry points on this definition.
    target_compile_definitions(probe_imgui PUBLIC GL_GLEXT_PROTOTYPES=1)
endif()
target_include_directories(probe_imgui PUBLIC "${imgui}" "${imgui}/backends" "${GLES_INCLUDE}" "${JSON_INCLUDE}")
target_link_libraries(probe_imgui PUBLIC SDL3::SDL3 Freetype::Freetype "${GLES_LIBRARY}")
# Record submissions from the actual renderers. The instrumentation is local to this executable.
set_source_files_properties("${backend}" PROPERTIES COMPILE_DEFINITIONS
    "ImGui_ImplOpenGL3_RenderDrawData=SubmitOverlayDrawData")
include(CTest)
set(PROBE_LAYOUT "" CACHE FILEPATH "Touch layout used by the GLES interaction tests")
if(BUILD_TESTING AND NOT PROBE_LAYOUT)
    set(catalog "${common}/../native/assets/touch_layout_catalog.json")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${catalog}")
    file(READ "${catalog}" layouts)
    string(JSON profiles GET "${layouts}" profiles shared)
    set(PROBE_LAYOUT "${CMAKE_CURRENT_BINARY_DIR}/touch.json")
    file(CONFIGURE OUTPUT "${PROBE_LAYOUT}" CONTENT [=[
{
  "schema": "eagler-touhou/native-touch/1",
  "profiles": @profiles@,
  "options": {"touchMovementMode": "joystick", "thpracTouchControlsEnabled": true},
  "fontPrefix": "native/assets/fonts/touch-sc"
}
]=] @ONLY)
endif()
function(add_probe target root)
    add_executable(${target} main.cpp Scenario.cpp
        "${root}/src/overlay/SdlImGuiOverlay.cpp" "${root}/src/overlay/RoomHud.cpp"
        "${root}/src/input/NativeTouch.cpp" "${root}/src/input/TouchPanels.cpp")
    target_include_directories(${target} PRIVATE "${root}/include" "${root}/src" "${common}/include")
    target_link_libraries(${target} PRIVATE probe_imgui)
endfunction()

function(test_probe target mode)
    # Pass native paths to the process. Long slash-only command lines can
    # abort in the Windows D3D11 driver before the first GL context exists.
    set(font "${common}/fonts/unifont.otf")
    set(frame "${CMAKE_CURRENT_BINARY_DIR}/${target}-${mode}.bmp")
    cmake_path(NATIVE_PATH PROBE_LAYOUT layout)
    cmake_path(NATIVE_PATH font font)
    cmake_path(NATIVE_PATH frame frame)
    add_test(NAME ${target}.${mode} COMMAND ${target} ${mode} "${layout}" "${font}" "${frame}")
    set_tests_properties(${target}.${mode} PROPERTIES WORKING_DIRECTORY "${common}/.." RUN_SERIAL TRUE)
endfunction()
add_probe(overlay_probe "${common}")
include("${common}/cmake/RoomChat.cmake")
eagler_add_room_chat_ui(overlay_probe)
if(PROBE_BASELINE)
    add_probe(overlay_baseline "${PROBE_BASELINE}")
    target_compile_definitions(overlay_baseline PRIVATE PROBE_BASELINE)
endif()
if(BUILD_TESTING)
    test_probe(overlay_probe separate)
    test_probe(overlay_probe combined)
    if(TARGET overlay_baseline)
        test_probe(overlay_baseline separate)
    endif()
endif()
