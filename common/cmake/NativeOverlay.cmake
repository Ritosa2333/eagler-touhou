include_guard(GLOBAL)

# One GL backend per host. Existing desktop practice menus can supply the
# ImGui core themselves. Android packages these components as shared libraries.
function(eagler_add_native_overlay target)
    cmake_parse_arguments(PARSE_ARGV 1 overlay "ROOM;IMGUI_CORE" "LOADER_HEADER" "")
    if(overlay_UNPARSED_ARGUMENTS OR overlay_KEYWORDS_MISSING_VALUES)
        message(FATAL_ERROR "Unexpected overlay arguments for ${target}: ${overlay_UNPARSED_ARGUMENTS}")
    endif()
    if(ANDROID)
        target_link_libraries(${target} PRIVATE eagler_android_imgui eagler_android_touch)
        if(overlay_ROOM)
            target_link_libraries(${target} PRIVATE eagler_android_room_chat)
        endif()
        return()
    endif()

    set(common "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/..")
    set(imgui "${common}/third_party/imgui")
    include("${common}/cmake/NativeTouch.cmake")
    eagler_enable_desktop_touch(${target} LOADER_HEADER "${overlay_LOADER_HEADER}")
    find_package(Freetype REQUIRED)
    target_link_libraries(${target} PRIVATE Freetype::Freetype)
    target_compile_definitions(${target} PRIVATE IMGUI_DISABLE_WIN32_FUNCTIONS)
    target_include_directories(${target} PRIVATE "${imgui}")
    if(NOT overlay_IMGUI_CORE)
        target_sources(${target} PRIVATE
            "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp"
            "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp"
            "${imgui}/imgui_freetype.cpp")
    endif()
    if(overlay_ROOM)
        include("${common}/cmake/RoomChat.cmake")
        eagler_add_room_chat(${target})
        target_sources(${target} PRIVATE
            "${common}/platform/native/netplay/RoomHost.cpp"
            "${common}/src/overlay/RoomHud.cpp"
            "${common}/src/overlay/SdlImGuiOverlay.cpp")
        set_property(SOURCE "${common}/src/overlay/SdlImGuiOverlay.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
        target_link_libraries(${target} PRIVATE eagler::native_room_services)
    endif()
endfunction()
