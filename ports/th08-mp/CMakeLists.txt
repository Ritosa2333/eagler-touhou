cmake_minimum_required(VERSION 3.27)
project(th08_multiplayer_desktop LANGUAGES C CXX)
include("../../common/cmake/NativeCompiler.cmake")

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")
if(EAGLER_BUILD_SDL_HOST)
    include("../../common/cmake/NativeRuntime.cmake")
    include("../../common/cmake/NativeGles.cmake")
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf CONFIG REQUIRED)
    find_package(RtMidi 6.1 CONFIG REQUIRED)
    find_package(Threads REQUIRED)
    set(TH08_FREETYPE_SOURCE "" CACHE PATH "Optional FreeType source directory")
    if(TH08_FREETYPE_SOURCE)
        add_subdirectory("${TH08_FREETYPE_SOURCE}" freetype EXCLUDE_FROM_ALL)
        set(freetype_target freetype)
    else()
        find_package(Freetype REQUIRED)
        set(freetype_target Freetype::Freetype)
    endif()

    set(TH08_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source directory")
    if(TH08_LIBDATACHANNEL_SOURCE)
        set(NO_MEDIA ON CACHE BOOL "Build WebRTC data channels only")
        set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
        set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
        set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build a static WebRTC library")
        add_subdirectory("${TH08_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
        add_subdirectory("${TH08_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    else()
        find_package(nlohmann_json CONFIG REQUIRED)
    endif()
    set(EAGLER_COMMON_NATIVE_WEBRTC ON)
    set(EAGLER_COMMON_NATIVE_ROOM ON)
    set(EAGLER_COMMON_NATIVE_RUNTIME ON)
endif()
add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/multiplayer/*.cpp)
list(FILTER game_sources EXCLUDE REGEX "/(RuntimeExports|LocalizationStub)[.]cpp$")
set(host_multiplayer_sources "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp/multiplayer/TextureJournal.cpp")
list(REMOVE_ITEM game_sources ${host_multiplayer_sources})
add_library(th08_runtime STATIC ${game_sources} web/cpp/third_party/softfloat.c)
target_compile_features(th08_runtime PUBLIC c_std_11 cxx_std_17)
target_compile_definitions(th08_runtime PUBLIC TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH08_NATIVE_ROOM=1
    TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1)
if(WIN32)
    target_compile_definitions(th08_runtime PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()
set_property(SOURCE web/cpp/third_party/softfloat.c APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
target_include_directories(th08_runtime PUBLIC web/cpp/game web/cpp/multiplayer PRIVATE portable/sdl)
target_link_libraries(th08_runtime PUBLIC eagler::netplay_headers)
eagler_configure_native_compiler(th08_runtime)

if(EAGLER_BUILD_SDL_HOST)
    set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
    set(desktop "${CMAKE_CURRENT_SOURCE_DIR}/../th08/desktop")
    set(netplay "${EAGLER_COMMON_ROOT}/src/netplay")
    file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/platform/*.cpp web/cpp/sdl/*.cpp)
    add_executable(th08-mp
        "${desktop}/Main.cpp" "${desktop}/Midi.cpp"
        portable/sdl/Renderer.cpp
        "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
        "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp"
        "${netplay}/NetplayCore.cpp" "${netplay}/NetplayProtocol.cpp" "${netplay}/NetplaySession.cpp"
        "${netplay}/SessionChannel.cpp" "${netplay}/RollbackJournal.cpp" "${netplay}/InputReplay.cpp"
        ${host_sources} ${host_multiplayer_sources})
    target_compile_features(th08-mp PRIVATE c_std_11 cxx_std_17)
    target_compile_definitions(th08-mp PRIVATE TH_SDL3=1 NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
    eagler_configure_native_compiler(th08-mp)
    target_include_directories(th08-mp PRIVATE "${desktop}" portable/sdl web/cpp/sdl web/cpp/multiplayer
        "${EAGLER_COMMON_ROOT}/include" "${imgui}")
    # Retain every game object from the former executable.
    target_link_libraries(th08-mp PRIVATE "$<LINK_LIBRARY:WHOLE_ARCHIVE,th08_runtime>"
        SDL3::SDL3 SDL3_ttf::SDL3_ttf "${freetype_target}"
        eagler::native_peer_transport nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th08-mp TH08_GLES)
    eagler_configure_native_identity(th08-mp "${desktop}/Main.cpp" th08mp)
    target_link_libraries(th08-mp PRIVATE RtMidi::rtmidi Threads::Threads)
    install(FILES "${EAGLER_COMMON_ROOT}/third_party/rtmidi/LICENSE"
        DESTINATION share/licenses/rtmidi COMPONENT NativeRuntime)
    eagler_install_native_runtime(th08-mp)
endif()
