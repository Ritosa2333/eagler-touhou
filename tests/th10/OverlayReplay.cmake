if(ANDROID OR TH10_MP_CHAT_PREVIEW)
    message(FATAL_ERROR "Use the desktop replay probe separately from the chat preview")
endif()
set(probe "${EAGLER_COMMON_ROOT}/tests/overlay")
set(replay_probe "${CMAKE_CURRENT_LIST_DIR}/overlay-replay.cpp")
if(PROBE_BASELINE)
    # Build the old hosts and their consumers against the same overlay interface.
    set(overlay_root "${PROBE_BASELINE}")
    set_property(SOURCE "${probe}/Scenario.cpp" "${replay_probe}"
        APPEND PROPERTY COMPILE_DEFINITIONS PROBE_BASELINE)
    set_property(SOURCE "${probe}/Scenario.cpp" "${EAGLER_COMMON_ROOT}/src/overlay/RoomChat.cpp"
        "${overlay_root}/src/overlay/SdlImGuiOverlay.cpp" "${overlay_root}/src/input/NativeTouch.cpp"
        APPEND PROPERTY INCLUDE_DIRECTORIES "${overlay_root}/include")
endif()
target_sources(th10-mp PRIVATE "${replay_probe}" "${probe}/Scenario.cpp"
    "${overlay_root}/src/input/NativeTouch.cpp" "${overlay_root}/src/input/TouchPanels.cpp")
set_property(SOURCE "${replay_probe}" "${probe}/Scenario.cpp"
    APPEND PROPERTY INCLUDE_DIRECTORIES "${probe}" "${overlay_root}/src")
set_property(SOURCE "${overlay_root}/src/input/NativeTouch.cpp" "${probe}/Scenario.cpp"
    APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
set_property(SOURCE "${imgui}/backends/imgui_impl_opengl3.cpp"
    APPEND PROPERTY COMPILE_DEFINITIONS ImGui_ImplOpenGL3_RenderDrawData=SubmitOverlayDrawData)
