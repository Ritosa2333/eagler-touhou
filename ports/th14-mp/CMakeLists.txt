cmake_minimum_required(VERSION 3.27)
project(th14_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
find_package(Threads REQUIRED)

include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(TH14_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
if(TH14_LIBDATACHANNEL_SOURCE)
    set(NO_MEDIA ON CACHE BOOL "Build WebRTC data channels only")
    set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
    set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build a static WebRTC library")
    add_subdirectory("${TH14_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        add_subdirectory("${TH14_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    endif()
endif()
if(NOT TARGET nlohmann_json::nlohmann_json)
    find_package(nlohmann_json CONFIG REQUIRED)
endif()

set(EAGLER_COMMON_NATIVE_WEBRTC ON)
set(EAGLER_COMMON_NATIVE_ROOM ON)
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)

set(runtime runtimes/th12)
set(cpp "${runtime}/th12_web/cpp")
file(GLOB runtime_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp" "${cpp}/sdl/*.cpp" "${cpp}/multiplayer/*.cpp")
add_executable(th14-mp desktop/Main.cpp "${runtime}/portable/sdl/Renderer.cpp" ${runtime_sources})
target_compile_definitions(th14-mp PRIVATE
    PORT_TITLE=14 TH14_MULTIPLAYER=1 TH14_NATIVE_ROOM=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH14_CPP_BOOT_WORKER=1 TH14_CPP_STAGE_WORKER=1 TH14_CPP_STAGE_DECODE=1 TH14_CPP_STAGE_RESOURCE_HANDSHAKE=1
    NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th14-mp PRIVATE "${cpp}" "${cpp}/multiplayer")
target_link_libraries(th14-mp PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads
    eagler::native_peer_transport eagler::session_channel eagler::input_replay nlohmann_json::nlohmann_json)
if(WIN32)
    target_link_libraries(th14-mp PRIVATE psapi)
endif()
eagler_link_native_gles(th14-mp TH14_GLES)
eagler_configure_native_compiler(th14-mp)
eagler_install_native_runtime(th14-mp)


include(CTest)
if(BUILD_TESTING)
    add_executable(th14-script-references ../th14/tests/native/script-reference-test.cpp "${cpp}/game/EclResource.cpp"
        "${cpp}/game/EclContext.cpp" "${cpp}/game/EclOwner.cpp" "${cpp}/game/EclInterpreter.cpp")
    target_compile_features(th14-script-references PRIVATE cxx_std_17)
    target_compile_definitions(th14-script-references PRIVATE PORT_TITLE=14)
    target_include_directories(th14-script-references PRIVATE "${cpp}")
    if(MSVC)
        target_compile_options(th14-script-references PRIVATE /UNDEBUG)
    else()
        target_compile_options(th14-script-references PRIVATE -UNDEBUG)
    endif()
    add_test(NAME th14.script-references COMMAND th14-script-references)

    add_executable(th14-room-description tests/native/room-description-test.cpp "${cpp}/multiplayer/RoomSetupTh14.cpp")
    target_include_directories(th14-room-description PRIVATE "${cpp}" "../../common/include")
    target_compile_definitions(th14-room-description PRIVATE PORT_TITLE=14)
    eagler_configure_native_compiler(th14-room-description)
    add_test(NAME th14.room-description COMMAND th14-room-description)

    add_executable(th14-beam-rules tests/native/beam-rules-test.cpp
        "${cpp}/game/ShotCallbacksTh14.cpp" "${cpp}/game/Movement.cpp")
    target_include_directories(th14-beam-rules PRIVATE "${cpp}")
    target_compile_definitions(th14-beam-rules PRIVATE PORT_TITLE=14 TH14_MULTIPLAYER=1)
    eagler_configure_native_compiler(th14-beam-rules)
    add_test(NAME th14.beam-rules COMMAND th14-beam-rules)

    add_executable(th14-music-prepare ../th14/tests/native/music-prepare-test.cpp)
    target_include_directories(th14-music-prepare PRIVATE "${cpp}" "${runtime}/portable/sdl")
    target_compile_definitions(th14-music-prepare PRIVATE PORT_TITLE=14 TH_NATIVE_PLATFORM=1)
    target_link_libraries(th14-music-prepare PRIVATE SDL3::SDL3)
    eagler_configure_native_compiler(th14-music-prepare)
    add_test(NAME th14.music-prepare COMMAND th14-music-prepare)
    set_tests_properties(th14.music-prepare PROPERTIES TIMEOUT 30)
    if(WIN32)
        set_property(TEST th14.music-prepare APPEND PROPERTY ENVIRONMENT_MODIFICATION
            "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3>")
    endif()
endif()
