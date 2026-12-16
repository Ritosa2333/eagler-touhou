cmake_minimum_required(VERSION 3.27)
project(th15_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use web/scripts/build-sdl-application.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

set(cpp web/cpp)
file(GLOB_RECURSE game_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp")
file(GLOB_RECURSE multiplayer_sources CONFIGURE_DEPENDS "${cpp}/multiplayer/*.cpp")
# Actual peer transport and spectator stage entry are application adapters.
set(host_multiplayer_sources
    ${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/multiplayer/NetplayRuntime.cpp
    ${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/multiplayer/SpectatorReplayStart.cpp)
list(REMOVE_ITEM multiplayer_sources ${host_multiplayer_sources})

add_library(th15_runtime STATIC ${game_sources} ${multiplayer_sources})
target_include_directories(th15_runtime PUBLIC "${cpp}/game" "${cpp}/multiplayer")
target_compile_definitions(th15_runtime PUBLIC
    TH15_MULTIPLAYER=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH_ENABLE_THPRAC=0 TH15_DEVELOPMENT_HARNESS=0 TH15_PRESENTATION_LAB=0
    NOMINMAX WIN32_LEAN_AND_MEAN)
eagler_configure_native_compiler(th15_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th15_runtime PUBLIC -fsigned-char)
endif()

if(EAGLER_BUILD_SDL_HOST)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    if(NOT TARGET SDL3_ttf::SDL3_ttf)
        find_package(SDL3_ttf CONFIG REQUIRED)
    endif()
    find_package(Threads REQUIRED)
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    set(TH15_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
    include("${CMAKE_CURRENT_SOURCE_DIR}/../../common/cmake/NativeRoomDependencies.cmake")
    eagler_add_native_room_dependencies("${CMAKE_CURRENT_SOURCE_DIR}/../../common" "${TH15_LIBDATACHANNEL_SOURCE}")
else()
    add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)
endif()
target_link_libraries(th15_runtime PUBLIC eagler::netplay_headers PRIVATE eagler::input_replay)

if(EAGLER_BUILD_SDL_HOST)
    file(GLOB_RECURSE host_sources CONFIGURE_DEPENDS "${cpp}/sdl/*.cpp")
    set(imgui "${CMAKE_CURRENT_SOURCE_DIR}/../../common/third_party/imgui")
    if(NOT TARGET Freetype::Freetype)
        find_package(Freetype REQUIRED)
    endif()
    set(common "${CMAKE_CURRENT_SOURCE_DIR}/../../common")
    add_executable(th15-mp desktop/Main.cpp
        "${common}/platform/native/netplay/RoomHost.cpp"
        "${common}/src/overlay/RoomHud.cpp" "${common}/src/overlay/SdlImGuiOverlay.cpp"
        portable/sdl/Renderer.cpp ${host_sources} ${host_multiplayer_sources}
        "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
        "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
    target_compile_definitions(th15-mp PRIVATE TH15_NATIVE_ROOM=1 IMGUI_DISABLE_WIN32_FUNCTIONS)
    target_include_directories(th15-mp PRIVATE "${cpp}" "${imgui}")
    target_link_libraries(th15-mp PRIVATE th15_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf Freetype::Freetype Threads::Threads
        eagler::native_peer_transport eagler::native_room_services eagler::session_channel nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th15-mp TH15_GLES)
    eagler_configure_native_compiler(th15-mp)
    include("../../common/cmake/NativeTouch.cmake")
    eagler_enable_desktop_touch(th15-mp)
    include("${common}/cmake/RoomChat.cmake")
    eagler_add_room_chat(th15-mp)
    set_property(SOURCE "${common}/src/overlay/SdlImGuiOverlay.cpp"
        APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
    eagler_configure_native_identity(th15-mp desktop/Main.cpp th15mp)
    eagler_install_native_runtime(th15-mp FONTS)
endif()

include(CTest)
if(TARGET th15-mp AND BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING
    AND EXISTS "${common}/../tools/testing/launcher-room/LauncherRoomCheck.cmake")
    include("${common}/../tools/testing/launcher-room/LauncherRoomCheck.cmake")
    set(modules "${CMAKE_CURRENT_BINARY_DIR}/launcher-check")
    configure_file(web/sdl-runtime/multiplayer.mjs "${modules}/multiplayer.mjs" COPYONLY)
    configure_file("${common}/browser/adonis-calibration.mjs" "${modules}/adonis-calibration.mjs" COPYONLY)
    eagler_test_launcher_room(th15 desktop/LauncherRoom.hpp web/cpp/multiplayer/SessionSetup.cpp
        "${modules}/multiplayer.mjs")
endif()
if(BUILD_TESTING)
    add_executable(th15-localization-test tests/native/localization.cpp)
    target_link_libraries(th15-localization-test PRIVATE th15_runtime)
    eagler_configure_native_compiler(th15-localization-test)
    add_test(NAME th15-localization COMMAND th15-localization-test)
endif()
