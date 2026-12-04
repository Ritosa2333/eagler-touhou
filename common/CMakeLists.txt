cmake_minimum_required(VERSION 3.20)

project(eagler-common VERSION 0.16.0 LANGUAGES CXX)

# Purple THPrac tools are source-level and opt-in. No ImGui/SDL dependency is
# introduced by this header-only target.
add_library(eagler_common_thprac INTERFACE)
add_library(eagler::thprac ALIAS eagler_common_thprac)
target_include_directories(eagler_common_thprac INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>")
target_compile_features(eagler_common_thprac INTERFACE cxx_std_17)

# Consumers such as Replay metadata readers need the shared protocol types even
# in ordinary (non-netplay) builds. Keep that dependency header-only so title
# builds do not accidentally pull transport/core implementation objects into
# their normal runtime.
add_library(eagler_common_netplay_headers INTERFACE)
add_library(eagler::netplay_headers ALIAS eagler_common_netplay_headers)

target_include_directories(eagler_common_netplay_headers INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>"
)

target_compile_features(eagler_common_netplay_headers INTERFACE cxx_std_17)

# File codec only: input types, not a title layout or a transport dependency.
add_library(eagler_common_input_replay INTERFACE)
add_library(eagler::input_replay ALIAS eagler_common_input_replay)
target_sources(eagler_common_input_replay INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/InputReplay.cpp>"
)
target_link_libraries(eagler_common_input_replay INTERFACE eagler::netplay_headers)

# Generic rollback storage is a separate component so future titles and tools
# can consume the validated storage layer without pulling Protocol/Core or any
# transport implementation into the target.
add_library(eagler_common_rollback INTERFACE)
add_library(eagler::rollback ALIAS eagler_common_rollback)

target_sources(eagler_common_rollback INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/RollbackJournal.cpp>"
)

target_link_libraries(eagler_common_rollback INTERFACE
    eagler::netplay_headers
)

# Browser peer networking is deliberately separate from netplay_base. Titles
# that use another transport can keep Protocol/Core without inheriting WebRTC
# or relay implementation sources. The consumer provides only the stable
# <netplay/NetplayTransportConfig.hpp> tag seam used for channel/global names.
add_library(eagler_common_browser_peer_transport INTERFACE)
add_library(eagler::browser_peer_transport ALIAS eagler_common_browser_peer_transport)

target_sources(eagler_common_browser_peer_transport INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/BrowserPeerTransport.cpp>"
)

target_link_libraries(eagler_common_browser_peer_transport INTERFACE
    eagler::netplay_headers
)

option(EAGLER_COMMON_NATIVE_WEBRTC "Build the native WebRTC peer transport" OFF)
option(EAGLER_COMMON_NATIVE_ROOM "Build native signaling for the shared room service" OFF)
option(EAGLER_COMMON_NATIVE_ROOM_SERVICES "Build native lobby and spectator socket services independently" OFF)
option(EAGLER_COMMON_NATIVE_UDP "Build the native UDP peer transport independently" OFF)
option(EAGLER_COMMON_NATIVE_HTTP "Build the native HTTP adapter independently" OFF)
option(EAGLER_COMMON_NATIVE_RUNTIME "Build installed native Runtime identity checks" OFF)
include(cmake/FileIdentity.cmake)

if(EAGLER_COMMON_NATIVE_RUNTIME)
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    if(NOT TARGET nlohmann_json::nlohmann_json)
        find_package(nlohmann_json CONFIG REQUIRED)
    endif()
    if(NOT TARGET OpenSSL::Crypto)
        find_package(OpenSSL REQUIRED COMPONENTS Crypto)
    endif()
    add_library(eagler_common_native_runtime STATIC src/io/NativeRuntime.cpp)
    add_library(eagler::native_runtime ALIAS eagler_common_native_runtime)
    target_include_directories(eagler_common_native_runtime PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/include")
    include(cmake/NativeCompiler.cmake)
    eagler_configure_native_compiler(eagler_common_native_runtime)
    target_link_libraries(eagler_common_native_runtime PRIVATE SDL3::SDL3 nlohmann_json::nlohmann_json OpenSSL::Crypto)
    eagler_link_file_identity(eagler_common_native_runtime)
endif()

if(EAGLER_COMMON_NATIVE_ROOM AND NOT EAGLER_COMMON_NATIVE_WEBRTC)
    message(FATAL_ERROR "EAGLER_COMMON_NATIVE_ROOM requires EAGLER_COMMON_NATIVE_WEBRTC")
endif()

set(_eagler_native_room_services ${EAGLER_COMMON_NATIVE_ROOM_SERVICES})
if(EAGLER_COMMON_NATIVE_ROOM)
    set(_eagler_native_room_services ON)
endif()

if(EAGLER_COMMON_NATIVE_HTTP OR _eagler_native_room_services)
    find_package(CURL 8.12 REQUIRED COMPONENTS HTTPS threadsafe)
    add_library(eagler_common_native_http STATIC src/netplay/NativeHttp.cpp)
    add_library(eagler::native_http ALIAS eagler_common_native_http)
    target_compile_features(eagler_common_native_http PUBLIC cxx_std_17)
    target_include_directories(eagler_common_native_http PUBLIC "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>")
    target_link_libraries(eagler_common_native_http PRIVATE CURL::libcurl)
    if(WIN32)
        target_link_libraries(eagler_common_native_http PRIVATE winhttp)
    endif()
    configure_file(third_party/curl/COPYING "licenses/LICENSE-curl.txt" COPYONLY)
    set_property(TARGET eagler_common_native_http PROPERTY EAGLER_NATIVE_RUNTIME_FILES
        "${CMAKE_CURRENT_BINARY_DIR}/licenses/LICENSE-curl.txt")
endif()

if(EAGLER_COMMON_NATIVE_UDP OR (EAGLER_COMMON_NATIVE_WEBRTC AND EAGLER_COMMON_NATIVE_ROOM))
    include(FetchContent)
    FetchContent_Declare(eagler_enet
        URL https://codeload.github.com/lsalzman/enet/tar.gz/refs/tags/v1.3.18
        URL_HASH SHA256=28603c895f9ed24a846478180ee72c7376b39b4bb1287b73877e5eae7d96b0dd)
    FetchContent_MakeAvailable(eagler_enet)
    add_library(eagler_common_native_udp_transport STATIC src/netplay/NativeUdpTransport.cpp)
    add_library(eagler::native_udp_transport ALIAS eagler_common_native_udp_transport)
    target_include_directories(eagler_common_native_udp_transport SYSTEM PRIVATE "${eagler_enet_SOURCE_DIR}/include")
    target_link_libraries(eagler_common_native_udp_transport PUBLIC eagler::netplay_headers PRIVATE enet)
    get_target_property(_eagler_enet_source enet SOURCE_DIR)
    configure_file("${_eagler_enet_source}/LICENSE" "licenses/LICENSE-ENet.txt" COPYONLY)
    set_property(TARGET eagler_common_native_udp_transport PROPERTY EAGLER_NATIVE_RUNTIME_FILES
        "${CMAKE_CURRENT_BINARY_DIR}/licenses/LICENSE-ENet.txt")
    if(WIN32)
        target_link_libraries(eagler_common_native_udp_transport PRIVATE ws2_32 winmm)
    endif()
    if(MSVC)
        target_compile_options(eagler_common_native_udp_transport PRIVATE /utf-8)
    endif()
endif()

if(EAGLER_COMMON_NATIVE_WEBRTC OR _eagler_native_room_services)
    find_package(Threads REQUIRED)
    if(NOT TARGET LibDataChannel::LibDataChannel)
        find_package(LibDataChannel CONFIG REQUIRED)
    endif()
    get_target_property(_eagler_datachannel_links LibDataChannel::LibDataChannel INTERFACE_LINK_LIBRARIES)
    if(_eagler_datachannel_links MATCHES "OpenSSL::" AND NOT TARGET OpenSSL::SSL)
        find_package(OpenSSL REQUIRED)
    endif()
endif()

if(_eagler_native_room_services)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        find_package(nlohmann_json CONFIG REQUIRED)
    endif()
    add_library(eagler_common_native_room_services STATIC
        src/netplay/NativeRoomSocket.cpp src/netplay/NativeLobby.cpp)
    add_library(eagler::native_room_services ALIAS eagler_common_native_room_services)
    target_link_libraries(eagler_common_native_room_services
        PUBLIC eagler::netplay_headers nlohmann_json::nlohmann_json
        PRIVATE LibDataChannel::LibDataChannel Threads::Threads eagler::native_http)
    if(WIN32)
        target_link_libraries(eagler_common_native_room_services PRIVATE crypt32)
    endif()
    if(MSVC)
        target_compile_options(eagler_common_native_room_services PRIVATE /utf-8)
    endif()
endif()

if(EAGLER_COMMON_NATIVE_WEBRTC)
    add_library(eagler_common_native_peer_transport STATIC src/netplay/NativePeerTransport.cpp)
    add_library(eagler::native_peer_transport ALIAS eagler_common_native_peer_transport)
    target_link_libraries(eagler_common_native_peer_transport
        PUBLIC eagler::netplay_headers
        PRIVATE LibDataChannel::LibDataChannel Threads::Threads)
    if(EAGLER_COMMON_NATIVE_ROOM)
        if(NOT TARGET SDL3::SDL3)
            find_package(SDL3 3.2 CONFIG REQUIRED)
        endif()
        target_sources(eagler_common_native_peer_transport PRIVATE
            src/netplay/NativeRoomTransport.cpp src/netplay/NativeAdaptiveRoute.cpp
            src/netplay/NativeStagePeerTransport.cpp src/netplay/DesktopSwarmTurn.cpp)
        target_link_libraries(eagler_common_native_peer_transport
            PUBLIC nlohmann_json::nlohmann_json
            PRIVATE eagler::native_room_services eagler::native_udp_transport SDL3::SDL3)
    endif()
endif()

# Logical input capture/replay is independent of transport and Protocol/Core.
# Keep it as its own component so title multiplayer gameplay can consume the
# validated input ownership layer without pulling the full netplay runtime.
# The consumer provides only <netplay/NetplayInputConfig.hpp>, which commits
# synchronized logical button lanes into title-owned gameplay state.
add_library(eagler_common_netplay_input INTERFACE)
add_library(eagler::netplay_input ALIAS eagler_common_netplay_input)

target_sources(eagler_common_netplay_input INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/NetplayInput.cpp>"
)

target_link_libraries(eagler_common_netplay_input INTERFACE
    eagler::netplay_headers
)

# Shared netplay sources compile inside the consumer target so they inherit the
# title's platform/toolchain settings and the small
# <netplay/NetplayProtocolConfig.hpp> wire-capability seam.
add_library(eagler_common_netplay_base INTERFACE)
add_library(eagler::netplay_base ALIAS eagler_common_netplay_base)

add_library(eagler_common_session_channel INTERFACE)
add_library(eagler::session_channel ALIAS eagler_common_session_channel)
target_sources(eagler_common_session_channel INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/SessionChannel.cpp>"
)
target_link_libraries(eagler_common_session_channel INTERFACE eagler::netplay_base)

target_sources(eagler_common_netplay_base INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/NetplayProtocol.cpp>"
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/NetplayCore.cpp>"
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/NetplaySession.cpp>"
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/src/netplay/WebSocketTransport.cpp>"
)

target_link_libraries(eagler_common_netplay_base INTERFACE
    eagler::rollback
)

option(EAGLER_COMMON_BUILD_TESTS "Build eagler-common standalone tests" ${PROJECT_IS_TOP_LEVEL})
if(EAGLER_COMMON_BUILD_TESTS)
    include(CTest)
    enable_testing()
    add_subdirectory(tests)
endif()
