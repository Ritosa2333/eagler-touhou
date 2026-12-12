cmake_minimum_required(VERSION 3.27)
project(th10_mp_desktop LANGUAGES C CXX)
include("../../common/cmake/NativeCompiler.cmake")

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")
if(EAGLER_BUILD_SDL_HOST)
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    if(NOT TARGET SDL3_ttf::SDL3_ttf)
        find_package(SDL3_ttf CONFIG REQUIRED)
    endif()
    find_package(Threads REQUIRED)
    if(NOT TARGET Freetype::Freetype)
        find_package(Freetype REQUIRED)
    endif()
    include("../../common/cmake/NativeRuntime.cmake")
    include("../../common/cmake/NativeGles.cmake")
    set(TH10_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
    include("../../common/cmake/NativeRoomDependencies.cmake")
    eagler_add_native_room_dependencies("${EAGLER_COMMON_ROOT}" "${TH10_LIBDATACHANNEL_SOURCE}")
elseif(NOT TARGET eagler::netplay_headers)
    add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)
endif()

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
list(FILTER game_sources EXCLUDE REGEX "/(LegacyBridge|LegacyCallbacks|Exports|Freestanding|LocalizationStub|WorldPlayer)[.]cpp$")
file(GLOB multiplayer_sources CONFIGURE_DEPENDS web/cpp/multiplayer/*.cpp)
set(host_multiplayer_sources "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp/multiplayer/NetplayRuntime.cpp")
list(REMOVE_ITEM multiplayer_sources ${host_multiplayer_sources})
set(softfloat web/cpp/rebuild/third_party/softfloat.c)
add_library(th10mp_runtime STATIC ${game_sources} ${multiplayer_sources} "${softfloat}")
target_compile_features(th10mp_runtime PUBLIC c_std_11 cxx_std_17)
target_compile_definitions(th10mp_runtime PUBLIC TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1 TH10_NATIVE_ROOM=1)
if(WIN32)
    target_compile_definitions(th10mp_runtime PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()
set_property(SOURCE "${softfloat}" APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
target_include_directories(th10mp_runtime PUBLIC web/cpp/game web/cpp/multiplayer PRIVATE portable/sdl)
target_link_libraries(th10mp_runtime PUBLIC eagler::netplay_headers
    INTERFACE eagler::input_replay eagler::rollback)
eagler_configure_native_compiler(th10mp_runtime)

if(EAGLER_BUILD_SDL_HOST)
    set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
    file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/platform/*.cpp web/cpp/sdl/*.cpp)
    list(FILTER host_sources EXCLUDE REGEX "/(ThpracUi|WorldPlayer)[.]cpp$")
    if(ANDROID)
        add_library(th10-mp SHARED)
        set_property(TARGET th10-mp APPEND PROPERTY EAGLER_ANDROID_LICENSES
            "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp/rebuild/third_party/fast_float.LICENSE")
        set_target_properties(th10-mp PROPERTIES OUTPUT_NAME th10mp)
        target_link_libraries(th10-mp PRIVATE eagler_android_imgui)
    else()
        add_executable(th10-mp)
        target_sources(th10-mp PRIVATE
            "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
            "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
    endif()
    target_sources(th10-mp PRIVATE desktop/Main.cpp portable/sdl/Renderer.cpp ${host_sources} ${host_multiplayer_sources})
    target_compile_definitions(th10-mp PRIVATE TH_SDL3=1 IMGUI_DISABLE_WIN32_FUNCTIONS NOMINMAX WIN32_LEAN_AND_MEAN)
    target_include_directories(th10-mp PRIVATE desktop portable/sdl "${imgui}")
    option(TH10_MP_ROOM_TEST "Enable unattended native room validation" OFF)
    if(TH10_MP_ROOM_TEST)
        set_property(SOURCE desktop/Main.cpp APPEND PROPERTY COMPILE_DEFINITIONS TH10_MP_ROOM_TEST=1)
    endif()
    option(TH10_MP_CHAT_PREVIEW "Build the local chat placement preview" OFF)
    option(TH10_MP_OVERLAY_PROBE "Measure touch and chat during a desktop replay" OFF)
    set(overlay_root "${EAGLER_COMMON_ROOT}")
    if(TH10_MP_OVERLAY_PROBE)
        if(ANDROID OR TH10_MP_CHAT_PREVIEW)
            message(FATAL_ERROR "Use the desktop replay probe separately from the chat preview")
        endif()
        set(probe "${EAGLER_COMMON_ROOT}/tests/overlay")
        if(PROBE_BASELINE)
            # Build the old hosts and their consumers against the same overlay interface.
            set(overlay_root "${PROBE_BASELINE}")
            set_property(SOURCE "${probe}/Scenario.cpp" tests/overlay-replay.cpp
                APPEND PROPERTY COMPILE_DEFINITIONS PROBE_BASELINE)
            set_property(SOURCE "${probe}/Scenario.cpp" "${EAGLER_COMMON_ROOT}/src/overlay/RoomChat.cpp"
                "${overlay_root}/src/overlay/SdlImGuiOverlay.cpp" "${overlay_root}/src/input/NativeTouch.cpp"
                APPEND PROPERTY INCLUDE_DIRECTORIES "${overlay_root}/include")
        endif()
        target_sources(th10-mp PRIVATE tests/overlay-replay.cpp "${probe}/Scenario.cpp"
            "${overlay_root}/src/input/NativeTouch.cpp" "${overlay_root}/src/input/TouchPanels.cpp")
        set_property(SOURCE tests/overlay-replay.cpp "${probe}/Scenario.cpp"
            APPEND PROPERTY INCLUDE_DIRECTORIES "${probe}" "${overlay_root}/src")
        set_property(SOURCE "${overlay_root}/src/input/NativeTouch.cpp" "${probe}/Scenario.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
        set_property(SOURCE "${imgui}/backends/imgui_impl_opengl3.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS ImGui_ImplOpenGL3_RenderDrawData=SubmitOverlayDrawData)
    elseif(TH10_MP_CHAT_PREVIEW)
        target_sources(th10-mp PRIVATE desktop/ChatPreview.cpp)
    elseif(NOT ANDROID)
        target_compile_definitions(th10-mp PRIVATE EAGLER_NATIVE_TOUCH=1)
        target_sources(th10-mp PRIVATE
            "${overlay_root}/src/input/NativeTouch.cpp" "${overlay_root}/src/input/TouchPanels.cpp")
        set_property(SOURCE "${overlay_root}/src/input/NativeTouch.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
    endif()
    if(TH10_MP_CHAT_PREVIEW OR TH10_MP_OVERLAY_PROBE)
        set_property(SOURCE desktop/Main.cpp desktop/ChatPreview.cpp portable/sdl/Renderer.cpp
            APPEND PROPERTY COMPILE_DEFINITIONS TH10_MP_CHAT_PREVIEW=1)
    endif()
    if(NOT ANDROID)
        target_sources(th10-mp PRIVATE
            "${EAGLER_COMMON_ROOT}/src/overlay/RoomHud.cpp"
            "${overlay_root}/src/overlay/SdlImGuiOverlay.cpp"
            "${imgui}/backends/imgui_impl_opengl3.cpp")
        target_include_directories(th10-mp PRIVATE "${imgui}/backends")
        set_property(SOURCE "${imgui}/backends/imgui_impl_opengl3.cpp"
            "${overlay_root}/src/overlay/SdlImGuiOverlay.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
        target_sources(th10-mp PRIVATE "${EAGLER_COMMON_ROOT}/platform/native/netplay/RoomHost.cpp")
        include("${EAGLER_COMMON_ROOT}/cmake/RoomChat.cmake")
        eagler_add_room_chat(th10-mp)
        add_custom_command(TARGET th10-mp POST_BUILD
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${EAGLER_COMMON_ROOT}/fonts/unifont.otf" "$<TARGET_FILE_DIR:th10-mp>/unifont.otf"
            COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${EAGLER_COMMON_ROOT}/fonts/OFL-Unifont.txt" "$<TARGET_FILE_DIR:th10-mp>/OFL-Unifont.txt")
        set_property(TARGET th10-mp APPEND PROPERTY EAGLER_NATIVE_RUNTIME_FILES
            "$<TARGET_FILE_DIR:th10-mp>/unifont.otf" "$<TARGET_FILE_DIR:th10-mp>/OFL-Unifont.txt"
            "${EAGLER_COMMON_ROOT}/fonts/blend.bin" "${EAGLER_COMMON_ROOT}/fonts/codepages.bin"
            "${EAGLER_COMMON_ROOT}/fonts/msgothic.ttc" "${EAGLER_COMMON_ROOT}/fonts/Umefont.LICENSE.html")
    endif()
    # Preserve the complete game object set used by the former executable.
    target_link_libraries(th10-mp PRIVATE "$<LINK_LIBRARY:WHOLE_ARCHIVE,th10mp_runtime>"
        SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads eagler::session_channel nlohmann_json::nlohmann_json)
    if(NOT ANDROID)
        target_link_libraries(th10-mp PRIVATE eagler::native_peer_transport eagler::native_room_services Freetype::Freetype)
    endif()
    eagler_configure_native_compiler(th10-mp)
    eagler_link_native_gles(th10-mp TH10_GLES)
    eagler_configure_native_identity(th10-mp desktop/Main.cpp th10mp)
    if(NOT ANDROID)
        eagler_install_native_runtime(th10-mp)
        install(FILES web/cpp/rebuild/third_party/fast_float.LICENSE DESTINATION licenses COMPONENT NativeRuntime)
    endif()
endif()

include(CTest)
if(BUILD_TESTING)
    include(../th10/tests/ScriptReferences.cmake)
    th10_add_script_reference_test(th10-mp-script-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp")
    th10_add_animation_reference_test(th10-mp-animation-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_stage_reference_test(th10-mp-stage-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_menu_reference_test(th10-mp-menu-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_runtime_reference_test(th10-mp-runtime-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    add_executable(th10-mp-localization-host ../th10/tests/localization-host-test.cpp)
    target_link_libraries(th10-mp-localization-host PRIVATE th10mp_runtime)
    eagler_configure_native_compiler(th10-mp-localization-host)
    add_test(NAME th10-mp-localization-host COMMAND th10-mp-localization-host)
    if(EAGLER_BUILD_SDL_HOST)
        th10_add_audio_reference_test(th10-mp-audio-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
        add_executable(th10-mp-file-host tests/file-host-test.cpp web/cpp/sdl/FileHost.cpp)
        target_include_directories(th10-mp-file-host PRIVATE desktop)
        target_compile_definitions(th10-mp-file-host PRIVATE TH_NATIVE_PLATFORM=1 TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1 NOMINMAX WIN32_LEAN_AND_MEAN)
        target_link_libraries(th10-mp-file-host PRIVATE SDL3::SDL3)
        th10_configure_reference_test(th10-mp-file-host "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" FALSE "${CMAKE_CURRENT_BINARY_DIR}/file-host-work")
        if(WIN32)
            set_property(TEST th10-mp-file-host APPEND PROPERTY ENVIRONMENT_MODIFICATION "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3>")
        endif()
    endif()
endif()
