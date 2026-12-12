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
target_include_directories(probe_imgui PUBLIC "${imgui}" "${imgui}/backends" "${GLES_INCLUDE}" "${JSON_INCLUDE}")
target_link_libraries(probe_imgui PUBLIC SDL3::SDL3 Freetype::Freetype "${GLES_LIBRARY}")
# Record submissions from the actual renderers. The instrumentation is local to this executable.
set_source_files_properties("${backend}" PROPERTIES COMPILE_DEFINITIONS
    "ImGui_ImplOpenGL3_RenderDrawData=SubmitOverlayDrawData")
function(add_probe target root)
    add_executable(${target} main.cpp
        "${root}/src/overlay/SdlImGuiOverlay.cpp" "${root}/src/overlay/RoomHud.cpp"
        "${root}/src/input/NativeTouch.cpp" "${root}/src/input/TouchPanels.cpp")
    target_include_directories(${target} PRIVATE "${root}/include" "${root}/src" "${common}/include")
    target_link_libraries(${target} PRIVATE probe_imgui)
endfunction()
add_probe(overlay_probe "${common}")
if(PROBE_BASELINE)
    add_probe(overlay_baseline "${PROBE_BASELINE}")
    target_compile_definitions(overlay_baseline PRIVATE PROBE_BASELINE)
endif()
