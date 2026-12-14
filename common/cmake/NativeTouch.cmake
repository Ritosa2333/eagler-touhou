include_guard(GLOBAL)

# The host supplies its ImGui core, FreeType and SDL/GLES targets. One backend
# serves all of its ImGui contexts, including the optional room overlay.
function(eagler_enable_desktop_touch target)
    cmake_parse_arguments(PARSE_ARGV 1 touch "" "LOADER_HEADER" "")
    include("${CMAKE_CURRENT_FUNCTION_LIST_DIR}/NativeJson.cmake")
    set(common "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/..")
    set(backend "${common}/third_party/imgui/backends")
    target_sources(${target} PRIVATE
        "${common}/src/input/NativeTouch.cpp"
        "${common}/src/input/TouchPanels.cpp"
        "${backend}/imgui_impl_opengl3.cpp")
    target_include_directories(${target} PRIVATE "${common}/include" "${backend}")
    target_compile_definitions(${target} PRIVATE EAGLER_NATIVE_TOUCH=1)
    if(touch_LOADER_HEADER)
        # Both source files include the backend API. Only the backend itself
        # needs the application's GL declarations and function pointers.
        set(loader "IMGUI_IMPL_OPENGL_LOADER_CUSTOM=\"${touch_LOADER_HEADER}\"")
    else()
        set(loader IMGUI_IMPL_OPENGL_ES3)
    endif()
    set_property(SOURCE "${common}/src/input/NativeTouch.cpp" "${backend}/imgui_impl_opengl3.cpp"
        APPEND PROPERTY COMPILE_DEFINITIONS "${loader}")
    target_link_libraries(${target} PRIVATE nlohmann_json::nlohmann_json)
endfunction()
