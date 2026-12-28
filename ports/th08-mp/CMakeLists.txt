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
    if(NOT ANDROID)
        find_package(SDL3 3.2 CONFIG REQUIRED)
        find_package(SDL3_ttf CONFIG REQUIRED)
        find_package(RtMidi 6.1 CONFIG REQUIRED)
    endif()
    find_package(Threads REQUIRED)
    set(TH08_FREETYPE_SOURCE "" CACHE PATH "Optional FreeType source directory")
    if(TH08_FREETYPE_SOURCE)
        add_subdirectory("${TH08_FREETYPE_SOURCE}" freetype EXCLUDE_FROM_ALL)
        set(freetype_target freetype)
    elseif(NOT ANDROID)
        find_package(Freetype REQUIRED)
        set(freetype_target Freetype::Freetype)
    endif()

    set(TH08_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source directory")
    include("${EAGLER_COMMON_ROOT}/cmake/NativeRoomDependencies.cmake")
    eagler_add_native_room_dependencies("${EAGLER_COMMON_ROOT}" "${TH08_LIBDATACHANNEL_SOURCE}")
else()
    add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)
endif()

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/multiplayer/*.cpp)
list(FILTER game_sources EXCLUDE REGEX "/(RuntimeExports|LocalizationStub)[.]cpp$")
set(host_multiplayer_sources "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp/multiplayer/TextureJournal.cpp")
list(REMOVE_ITEM game_sources ${host_multiplayer_sources})
# Android can link both editions into one application.
set(th08_core th08_runtime)
if(ANDROID)
    set(th08_core th08_mp_runtime)
endif()
add_library(${th08_core} STATIC ${game_sources} web/cpp/third_party/softfloat.c)
target_compile_features(${th08_core} PUBLIC c_std_11 cxx_std_17)
target_compile_definitions(${th08_core} PUBLIC TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH08_NATIVE_ROOM=1
    TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1)
if(WIN32)
    target_compile_definitions(${th08_core} PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()
set_property(SOURCE web/cpp/third_party/softfloat.c APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
target_include_directories(${th08_core} PUBLIC web/cpp/game web/cpp/multiplayer PRIVATE portable/sdl)
target_link_libraries(${th08_core} PUBLIC eagler::netplay_headers)
eagler_configure_native_compiler(${th08_core})

if(EAGLER_BUILD_SDL_HOST)
    set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
    set(desktop "${CMAKE_CURRENT_SOURCE_DIR}/../th08/desktop")
    file(GLOB host_sources CONFIGURE_DEPENDS web/cpp/platform/*.cpp web/cpp/sdl/*.cpp)
    if(ANDROID)
        add_library(th08-mp SHARED)
        set_property(TARGET th08-mp PROPERTY EAGLER_ANDROID_LICENSES "")
        set_target_properties(th08-mp PROPERTIES OUTPUT_NAME th08mp)
        target_link_libraries(th08-mp PRIVATE eagler_android_imgui)
    else()
        add_executable(th08-mp)
        include("${EAGLER_COMMON_ROOT}/cmake/NativeTouch.cmake")
        eagler_enable_desktop_touch(th08-mp)
        include("${EAGLER_COMMON_ROOT}/cmake/RoomChat.cmake")
        eagler_add_room_chat(th08-mp)
        target_sources(th08-mp PRIVATE "${desktop}/Midi.cpp"
            "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
            "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp"
            "${EAGLER_COMMON_ROOT}/platform/native/netplay/RoomHost.cpp"
            "${EAGLER_COMMON_ROOT}/src/overlay/RoomHud.cpp"
            "${EAGLER_COMMON_ROOT}/src/overlay/SdlImGuiOverlay.cpp")
        set_property(SOURCE "${EAGLER_COMMON_ROOT}/src/overlay/SdlImGuiOverlay.cpp"
            APPEND PROPERTY COMPILE_DEFINITIONS IMGUI_IMPL_OPENGL_ES3)
        target_link_libraries(th08-mp PRIVATE eagler::native_peer_transport eagler::native_room_services
            "${freetype_target}" RtMidi::rtmidi)
    endif()
    target_sources(th08-mp PRIVATE "${desktop}/Main.cpp" portable/sdl/Renderer.cpp
        ${host_sources} ${host_multiplayer_sources})
    target_compile_features(th08-mp PRIVATE c_std_11 cxx_std_17)
    target_compile_definitions(th08-mp PRIVATE TH_SDL3=1 NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
    eagler_configure_native_compiler(th08-mp)
    target_include_directories(th08-mp PRIVATE "${desktop}" portable/sdl web/cpp/sdl web/cpp/multiplayer
        "${EAGLER_COMMON_ROOT}/include" "${imgui}")
    # Retain every game object from the former executable.
    target_link_libraries(th08-mp PRIVATE "$<LINK_LIBRARY:WHOLE_ARCHIVE,${th08_core}>"
        SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads
        eagler::session_channel eagler::input_replay nlohmann_json::nlohmann_json)
    eagler_link_native_gles(th08-mp TH08_GLES)
    eagler_configure_native_identity(th08-mp "${desktop}/Main.cpp" th08mp)
    if(NOT ANDROID)
        install(FILES "${EAGLER_COMMON_ROOT}/third_party/rtmidi/LICENSE"
            DESTINATION share/licenses/rtmidi COMPONENT NativeRuntime)
        eagler_install_native_runtime(th08-mp FONTS)
    endif()
endif()
