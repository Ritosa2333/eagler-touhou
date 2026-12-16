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

# Compile game-independent sources once per toolchain. Protocol and input
# bindings below still compile with the adapter that declares their wire rules.
function(eagler_netplay_library name)
    add_library(eagler_common_${name} STATIC EXCLUDE_FROM_ALL ${ARGN})
    add_library(eagler::${name} ALIAS eagler_common_${name})
    target_link_libraries(eagler_common_${name} PUBLIC eagler::netplay_headers)
    set_property(TARGET eagler_common_${name} PROPERTY POSITION_INDEPENDENT_CODE ON)
endfunction()

eagler_netplay_library(input_replay core/netplay/InputReplay.cpp)
eagler_netplay_library(rollback core/netplay/RollbackJournal.cpp)
eagler_netplay_library(browser_peer_transport platform/web/netplay/BrowserPeerTransport.cpp)
eagler_netplay_library(netplay_core
    core/netplay/NetplayCore.cpp core/netplay/NetplaySession.cpp)
eagler_netplay_library(websocket_transport transport/websocket/WebSocketTransport.cpp)
target_link_libraries(eagler_common_netplay_core PUBLIC eagler::rollback)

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

set(_eagler_native_room_services ${EAGLER_COMMON_NATIVE_ROOM_SERVICES})
if(EAGLER_COMMON_NATIVE_ROOM)
    set(_eagler_native_room_services ON)
endif()

if(EAGLER_COMMON_NATIVE_HTTP OR _eagler_native_room_services)
    find_package(CURL 8.12 REQUIRED COMPONENTS HTTPS threadsafe)
    add_library(eagler_common_native_http STATIC platform/native/netplay/NativeHttp.cpp)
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

if(EAGLER_COMMON_NATIVE_UDP OR EAGLER_COMMON_NATIVE_ROOM)
    include(FetchContent)
    FetchContent_Declare(eagler_enet
        URL https://codeload.github.com/lsalzman/enet/tar.gz/refs/tags/v1.3.18
        URL_HASH SHA256=28603c895f9ed24a846478180ee72c7376b39b4bb1287b73877e5eae7d96b0dd)
    FetchContent_MakeAvailable(eagler_enet)
    add_library(eagler_common_native_udp_transport STATIC transport/udp/NativeUdpTransport.cpp)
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
endif()
# A standalone lobby may use an installed WebSocket SDK. Full rooms with
# WebRTC explicitly disabled always use the WS-only source subset.
set(_room_uses_rtc_sdk ${EAGLER_COMMON_NATIVE_WEBRTC})
if(_eagler_native_room_services AND NOT EAGLER_COMMON_NATIVE_ROOM AND NOT EAGLER_COMMON_ROOM_SDK_SOURCE)
    set(_room_uses_rtc_sdk ON)
endif()
if(_room_uses_rtc_sdk)
    if(NOT TARGET LibDataChannel::LibDataChannel)
        find_package(LibDataChannel CONFIG REQUIRED)
    endif()
    get_target_property(_eagler_datachannel_links LibDataChannel::LibDataChannel INTERFACE_LINK_LIBRARIES)
    if(_eagler_datachannel_links MATCHES "OpenSSL::" AND NOT TARGET OpenSSL::SSL)
        find_package(OpenSSL REQUIRED)
    endif()
endif()

if(_eagler_native_room_services)
    if(_room_uses_rtc_sdk)
        get_target_property(_sdk LibDataChannel::LibDataChannel ALIASED_TARGET)
        if(NOT _sdk)
            set(_sdk LibDataChannel::LibDataChannel)
        endif()
        add_library(eagler::websocket_sdk ALIAS ${_sdk})
    else()
        include(cmake/NativeWebSocket.cmake)
        eagler_add_websocket_sdk("${EAGLER_COMMON_ROOM_SDK_SOURCE}")
    endif()
    if(NOT TARGET nlohmann_json::nlohmann_json)
        find_package(nlohmann_json CONFIG REQUIRED)
    endif()
    add_library(eagler_common_native_room_services STATIC
        platform/native/netplay/LauncherRoom.cpp
        transport/websocket/NativeRoomSocket.cpp platform/native/netplay/NativeLobby.cpp)
    add_library(eagler::native_room_services ALIAS eagler_common_native_room_services)
    target_link_libraries(eagler_common_native_room_services
        PUBLIC eagler::netplay_headers nlohmann_json::nlohmann_json
        PRIVATE eagler::websocket_sdk Threads::Threads eagler::native_http)
    if(WIN32)
        target_link_libraries(eagler_common_native_room_services PRIVATE crypt32)
    endif()
    if(MSVC)
        target_compile_options(eagler_common_native_room_services PRIVATE /utf-8)
    endif()
endif()

if(EAGLER_COMMON_NATIVE_WEBRTC)
    eagler_netplay_library(native_webrtc transport/webrtc/NativePeerTransport.cpp)
    target_link_libraries(eagler_common_native_webrtc PRIVATE LibDataChannel::LibDataChannel Threads::Threads)
endif()

if(EAGLER_COMMON_NATIVE_ROOM)
    eagler_netplay_library(native_peer_transport
        platform/native/netplay/NativeRoomTransport.cpp platform/native/netplay/NativeStagePeerTransport.cpp)
    target_link_libraries(eagler_common_native_peer_transport
        PUBLIC nlohmann_json::nlohmann_json
        PRIVATE Threads::Threads eagler::native_room_services eagler::native_udp_transport)
    if(EAGLER_COMMON_NATIVE_WEBRTC)
        if(NOT TARGET SDL3::SDL3)
            find_package(SDL3 3.2 CONFIG REQUIRED)
        endif()
        target_compile_definitions(eagler_common_native_peer_transport PRIVATE EAGLER_ROOM_WEBRTC=1)
        target_sources(eagler_common_native_peer_transport PRIVATE transport/webrtc/RtcRoomSession.cpp
            transport/webrtc/NativeAdaptiveRoute.cpp transport/webrtc/DesktopSwarmTurn.cpp)
        target_include_directories(eagler_common_native_peer_transport PRIVATE platform/native/netplay)
        target_link_libraries(eagler_common_native_peer_transport PRIVATE
            eagler::native_webrtc LibDataChannel::LibDataChannel SDL3::SDL3)
    endif()
    # Include transport capabilities in the installed, hashed runtime file set.
    if(NOT ANDROID)
        set(_room_profile "${CMAKE_CURRENT_BINARY_DIR}/native-room.json")
        file(GENERATE OUTPUT "${_room_profile}"
            CONTENT "{\"webRtc\":$<IF:$<BOOL:${EAGLER_COMMON_NATIVE_WEBRTC}>,true,false>}\n")
        set_property(TARGET eagler_common_native_peer_transport APPEND PROPERTY
            EAGLER_NATIVE_RUNTIME_FILES "${_room_profile}")
    endif()
elseif(EAGLER_COMMON_NATIVE_WEBRTC)
    add_library(eagler_common_native_peer_transport INTERFACE)
    add_library(eagler::native_peer_transport ALIAS eagler_common_native_peer_transport)
    target_link_libraries(eagler_common_native_peer_transport INTERFACE eagler::native_webrtc)
endif()

# Logical input capture/replay is independent of transport and Protocol/Core.
# Keep it as its own component so title multiplayer gameplay can consume the
# validated input ownership layer without pulling the full netplay runtime.
# The consumer provides only <netplay/NetplayInputConfig.hpp>, which commits
# synchronized logical button lanes into title-owned gameplay state.
add_library(eagler_common_netplay_input INTERFACE)
add_library(eagler::netplay_input ALIAS eagler_common_netplay_input)

target_sources(eagler_common_netplay_input INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/core/netplay/NetplayInput.cpp>"
)

target_link_libraries(eagler_common_netplay_input INTERFACE
    eagler::netplay_headers
)

# The wire magic and permitted analog modes belong to the final consumer.
add_library(eagler_common_netplay_base INTERFACE)
add_library(eagler::netplay_base ALIAS eagler_common_netplay_base)
target_sources(eagler_common_netplay_base INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/core/netplay/NetplayProtocol.cpp>")
target_link_libraries(eagler_common_netplay_base INTERFACE eagler::netplay_core)

eagler_netplay_library(session_channel core/netplay/SessionChannel.cpp)
target_link_libraries(eagler_common_session_channel INTERFACE eagler::netplay_base)

option(EAGLER_COMMON_BUILD_TESTS "Build eagler-common standalone tests" ${PROJECT_IS_TOP_LEVEL})
if(EAGLER_COMMON_BUILD_TESTS)
    include(CTest)
    enable_testing()
    add_subdirectory(tests)
endif()
