cmake_minimum_required(VERSION 3.27)
project(th11_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
option(EAGLER_BUILD_SDL_HOST "Build the native SDL application" ON)
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")

if(EAGLER_BUILD_SDL_HOST)
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    if(NOT TARGET SDL3_ttf::SDL3_ttf)
        find_package(SDL3_ttf CONFIG REQUIRED)
    endif()
    if(NOT TARGET Freetype::Freetype)
        find_package(Freetype REQUIRED)
    endif()
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    set(TH11_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
    include("${EAGLER_COMMON_ROOT}/cmake/NativeRoomDependencies.cmake")
    eagler_add_native_room_dependencies("${EAGLER_COMMON_ROOT}" "${TH11_LIBDATACHANNEL_SOURCE}")
else()
    add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)
endif()

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
add_library(th11-mp_runtime STATIC ${game_sources})
target_compile_features(th11-mp_runtime PUBLIC cxx_std_17)
target_compile_definitions(th11-mp_runtime PUBLIC TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH11_MULTIPLAYER=1 TH11_DEVELOPMENT_HARNESS=0)
target_compile_definitions(th11-mp_runtime PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th11-mp_runtime PUBLIC "${EAGLER_COMMON_ROOT}/include" PRIVATE web/cpp/multiplayer)
eagler_configure_native_compiler(th11-mp_runtime)
if(ANDROID)
    set_target_properties(th11-mp_runtime PROPERTIES POSITION_INDEPENDENT_CODE ON)
endif()

include(CTest)
if(BUILD_TESTING)
    foreach(check cadence ending-controls)
        add_executable(th11-mp-${check} portable/${check}-check.cpp)
        target_include_directories(th11-mp-${check} PRIVATE portable/sdl)
        target_link_libraries(th11-mp-${check} PRIVATE th11-mp_runtime)
        eagler_configure_native_compiler(th11-mp-${check})
        if(MSVC)
            target_compile_options(th11-mp-${check} PRIVATE /UNDEBUG)
        else()
            target_compile_options(th11-mp-${check} PRIVATE -UNDEBUG)
        endif()
        add_test(NAME th11-mp.${check} COMMAND th11-mp-${check})
    endforeach()
    target_link_libraries(th11-mp-ending-controls PRIVATE eagler::rollback)
endif()

if(NOT EAGLER_BUILD_SDL_HOST)
    return()
endif()

set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/sdl/*.cpp web/cpp/multiplayer/*.cpp)
list(FILTER host_sources EXCLUDE REGEX "/ThpracUi[.]cpp$")
add_executable(th11-mp desktop/Main.cpp desktop/LauncherRoom.cpp portable/sdl/Renderer.cpp ${host_sources}
    "${EAGLER_COMMON_ROOT}/platform/native/netplay/RoomHost.cpp"
    "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
    "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
include("${EAGLER_COMMON_ROOT}/cmake/RoomChat.cmake")
eagler_add_room_chat(th11-mp)
target_sources(th11-mp PRIVATE "${EAGLER_COMMON_ROOT}/src/overlay/RoomHud.cpp"
    "${EAGLER_COMMON_ROOT}/src/overlay/SdlImGuiOverlay.cpp" "${imgui}/backends/imgui_impl_opengl3.cpp")
target_include_directories(th11-mp PRIVATE "${imgui}/backends")
set_property(SOURCE "${imgui}/backends/imgui_impl_opengl3.cpp"
    "${EAGLER_COMMON_ROOT}/src/overlay/SdlImGuiOverlay.cpp"
    APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
target_compile_definitions(th11-mp PRIVATE TH11_NATIVE_ROOM=1 NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
target_include_directories(th11-mp PRIVATE desktop web/cpp/multiplayer "${imgui}")
target_link_libraries(th11-mp PRIVATE "$<LINK_LIBRARY:WHOLE_ARCHIVE,th11-mp_runtime>"
    SDL3::SDL3 SDL3_ttf::SDL3_ttf Freetype::Freetype
    eagler::native_peer_transport eagler::native_room_services eagler::session_channel eagler::input_replay eagler::rollback
    nlohmann_json::nlohmann_json)

eagler_link_native_gles(th11-mp TH11_GLES)
eagler_configure_native_compiler(th11-mp)
eagler_configure_native_identity(th11-mp desktop/Main.cpp th11mp)

eagler_install_native_runtime(th11-mp FONTS)

if(BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING
    AND EXISTS "${EAGLER_COMMON_ROOT}/../tools/testing/launcher-room/LauncherRoomCheck.cmake")
    include("${EAGLER_COMMON_ROOT}/../tools/testing/launcher-room/LauncherRoomCheck.cmake")
    set(modules "${CMAKE_CURRENT_BINARY_DIR}/launcher-check")
    configure_file(web/sdl-runtime/multiplayer.mjs "${modules}/multiplayer.mjs" COPYONLY)
    configure_file(portable/browser/multiplayer-replay.mjs "${modules}/multiplayer-replay.mjs" COPYONLY)
    configure_file("${EAGLER_COMMON_ROOT}/browser/adonis-calibration.mjs" "${modules}/adonis-calibration.mjs" COPYONLY)
    eagler_test_launcher_room(th11 desktop/Host.hpp web/cpp/multiplayer/SessionSetup.cpp
        "${modules}/multiplayer.mjs" desktop/LauncherRoom.cpp)
endif()
