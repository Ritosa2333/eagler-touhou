cmake_minimum_required(VERSION 3.27)
project(th09 LANGUAGES CXX)
include("../../common/cmake/NativeRuntime.cmake")
include("../../common/cmake/NativeCompiler.cmake")
include("../../common/cmake/NativeGles.cmake")

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use web/scripts/build-sdl.mjs for the Web host.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)

set(TH_MESA_ROOT "" CACHE PATH "Directory containing mesa-devel and mesa-release")
if(TH_MESA_ROOT AND NOT TH09_GLES_ROOT)
    set(TH09_GLES_ROOT "${TH_MESA_ROOT}/mesa-devel" CACHE PATH "GLES SDK")
endif()

set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "eagler-common source directory")
set(TH09_LIBDATACHANNEL_SOURCE "" CACHE PATH "libdatachannel checkout for native multiplayer")
set(TH09_SWARM_TURN_HELPER "" CACHE FILEPATH "Optional Windows eagler-swarm-turn executable")
if(NOT EXISTS "${EAGLER_COMMON_ROOT}/include/eagler/netplay/SessionChannel.hpp")
    message(FATAL_ERROR "Use a checkout containing common or set EAGLER_COMMON_ROOT.")
endif()

file(GLOB TH09_SOURCES CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/sdl/*.cpp web/cpp/multiplayer/*.cpp)
set(NETPLAY_ROOT "${EAGLER_COMMON_ROOT}/src/netplay")
set(TH09_SOURCES_ALL
    desktop/main.cpp
    portable/sdl/Renderer.cpp
    ${TH09_SOURCES}
    "${NETPLAY_ROOT}/BrowserPeerTransport.cpp"
    "${NETPLAY_ROOT}/NetplayCore.cpp"
    "${NETPLAY_ROOT}/NetplayProtocol.cpp"
    "${NETPLAY_ROOT}/NetplaySession.cpp"
    "${NETPLAY_ROOT}/SessionChannel.cpp"
    "${NETPLAY_ROOT}/RollbackJournal.cpp"
)
add_executable(th09 ${TH09_SOURCES_ALL})
option(TH09_PROFILE_OVERLAY "Measure desktop overlay rendering in a test run" OFF)
if(TH09_PROFILE_OVERLAY)
    set_property(SOURCE portable/sdl/Renderer.cpp APPEND PROPERTY COMPILE_DEFINITIONS TH09_PROFILE_OVERLAY=1)
endif()
eagler_configure_native_compiler(th09)
target_compile_definitions(th09 PRIVATE
    NOMINMAX WIN32_LEAN_AND_MEAN TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH09_DEVELOPMENT_HARNESS=0)
option(TH09_PERFORMANCE_DIAGNOSTICS "Record existing phase counters with --frame-times" OFF)
if(TH09_PERFORMANCE_DIAGNOSTICS)
    target_compile_definitions(th09 PRIVATE TH09_NATIVE_PERFORMANCE=1)
endif()
option(TH09_DESKTOP_MOTION_SMOOTHING "Enable experimental native midpoint frames" OFF)
if(TH09_DESKTOP_MOTION_SMOOTHING)
    target_compile_definitions(th09 PRIVATE TH09_DESKTOP_MOTION_SMOOTHING=1)
endif()
target_include_directories(th09 PRIVATE
    web/cpp/sdl web/cpp/multiplayer "${EAGLER_COMMON_ROOT}/include")
if(WIN32 AND NOT MSVC)
    target_compile_definitions(th09 PRIVATE _WIN32_WINNT=0x0A00 NTDDI_VERSION=0x0A000000)
endif()
target_link_libraries(th09 PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf)
eagler_link_native_gles(th09 TH09_GLES)
if(WIN32)
    target_link_libraries(th09 PRIVATE gdi32)
endif()

option(TH09_RMLUI_OVERLAY "Build the native RmlUi room overlay" ON)

if(TH09_LIBDATACHANNEL_SOURCE)
    file(STRINGS "${TH09_LIBDATACHANNEL_SOURCE}/include/rtc/configuration.hpp"
        TH09_STUN_OBSERVATIONS REGEX "^#define RTC_HAS_STUN_OBSERVATIONS 1$")
    if(NOT TH09_STUN_OBSERVATIONS)
        message(WARNING "Native th09 will build without NAT4 observations. See common/third_party/libdatachannel/README.md for the pinned patches.")
    endif()
    set(NO_MEDIA ON CACHE BOOL "Build data channels only")
    set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
    set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build static WebRTC")
    add_subdirectory("${TH09_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
    add_subdirectory("${TH09_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    set(EAGLER_COMMON_NATIVE_WEBRTC ON)
    set(EAGLER_COMMON_NATIVE_ROOM ON)
    set(EAGLER_COMMON_NATIVE_RUNTIME ON)
    add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)
    target_link_libraries(th09 PRIVATE eagler::native_peer_transport nlohmann_json::nlohmann_json)
    eagler_configure_native_identity(th09 desktop/Host.cpp th09mp)
    target_sources(th09 PRIVATE desktop/Host.cpp)
    target_compile_definitions(th09 PRIVATE TH09_NATIVE_ROOM=1)
    get_target_property(enet_source enet SOURCE_DIR)
    add_custom_command(TARGET th09 POST_BUILD
        COMMAND "${CMAKE_COMMAND}" -E copy_if_different
            "${enet_source}/LICENSE" "$<TARGET_FILE_DIR:th09>/LICENSE-ENet.txt" VERBATIM)
    target_sources(th09 PRIVATE desktop/SpectatorStream.cpp)
    if(EAGLER_COMMON_BUILD_TESTS)
        enable_testing()
        add_executable(th09_spectator_stream_test desktop/tests/spectator-stream-test.cpp desktop/SpectatorStream.cpp)
        target_link_libraries(th09_spectator_stream_test PRIVATE eagler::native_peer_transport LibDataChannel::LibDataChannel)
        add_test(NAME th09.spectator-stream COMMAND th09_spectator_stream_test)
        set_tests_properties(th09.spectator-stream PROPERTIES TIMEOUT 30)
    endif()
    if(TH09_RMLUI_OVERLAY)
        include(desktop/RmlOverlay.cmake)
    else()
        if(NOT WIN32)
            message(FATAL_ERROR "The legacy ImGui overlay requires Windows. Use TH09_RMLUI_OVERLAY=ON for this host.")
        endif()
        include(desktop/ImGuiOverlay.cmake)
    endif()
    if(TH09_SWARM_TURN_HELPER)
        if(NOT EXISTS "${TH09_SWARM_TURN_HELPER}")
            message(FATAL_ERROR "TH09_SWARM_TURN_HELPER does not exist")
        endif()
        add_custom_command(TARGET th09 POST_BUILD COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${TH09_SWARM_TURN_HELPER}" "$<TARGET_FILE_DIR:th09>/eagler-swarm-turn.exe")
    endif()
endif()

eagler_install_native_runtime(th09)
if(TH09_LIBDATACHANNEL_SOURCE)
    install(FILES "${enet_source}/LICENSE" DESTINATION bin RENAME LICENSE-ENet.txt COMPONENT NativeRuntime)
    if(TH09_SWARM_TURN_HELPER)
        install(PROGRAMS "${TH09_SWARM_TURN_HELPER}" DESTINATION bin COMPONENT NativeRuntime)
    endif()
endif()
