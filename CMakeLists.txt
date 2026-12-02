cmake_minimum_required(VERSION 3.27)
project(th10_mp_desktop LANGUAGES C CXX)
include("../../common/cmake/NativeRuntime.cmake")
include("../../common/cmake/NativeGles.cmake")

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
find_package(Threads REQUIRED)
find_package(Freetype REQUIRED)

set(TH10_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
if(TH10_LIBDATACHANNEL_SOURCE)
    set(NO_MEDIA ON CACHE BOOL "Build WebRTC data channels only")
    set(NO_EXAMPLES ON CACHE BOOL "Skip libdatachannel examples")
    set(NO_TESTS ON CACHE BOOL "Skip libdatachannel tests")
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "Build a static WebRTC library")
    add_subdirectory("${TH10_LIBDATACHANNEL_SOURCE}" libdatachannel EXCLUDE_FROM_ALL)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        add_subdirectory("${TH10_LIBDATACHANNEL_SOURCE}/deps/json" json EXCLUDE_FROM_ALL)
    endif()
endif()
if(NOT TARGET nlohmann_json::nlohmann_json)
    find_package(nlohmann_json CONFIG REQUIRED)
endif()

set(EAGLER_COMMON_NATIVE_WEBRTC ON)
set(EAGLER_COMMON_NATIVE_ROOM ON)
add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)

file(GLOB runtime_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/platform/*.cpp
    web/cpp/sdl/*.cpp web/cpp/multiplayer/*.cpp)
list(FILTER runtime_sources EXCLUDE REGEX "/(LegacyBridge|LegacyCallbacks|Exports|Freestanding|LocalizationStub|ThpracUi|WorldPlayer)[.]cpp$")

set(softfloat web/cpp/rebuild/third_party/softfloat.c)
set(imgui "../../common/third_party/imgui")
add_executable(th10-mp desktop/Main.cpp portable/sdl/Renderer.cpp "${softfloat}" ${runtime_sources}
    "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
    "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
set_target_properties(th10-mp PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
target_compile_features(th10-mp PRIVATE c_std_11)
set_property(SOURCE "${softfloat}" APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
target_compile_definitions(th10-mp PRIVATE TH_SDL3=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1 TH10_NATIVE_ROOM=1
    IMGUI_DISABLE_WIN32_FUNCTIONS NOMINMAX WIN32_LEAN_AND_MEAN)
eagler_configure_native_compiler(th10-mp)
target_include_directories(th10-mp PRIVATE desktop portable/sdl web/cpp/multiplayer "${imgui}")
target_link_libraries(th10-mp PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads
    eagler::native_peer_transport eagler::session_channel eagler::input_replay eagler::rollback
    Freetype::Freetype nlohmann_json::nlohmann_json)

eagler_link_native_gles(th10-mp TH10_GLES)

eagler_install_native_runtime(th10-mp)

include(CTest)
if(BUILD_TESTING)
    include(../th10/tests/ScriptReferences.cmake)
    th10_add_script_reference_test(th10-mp-script-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp")
    th10_add_animation_reference_test(th10-mp-animation-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_audio_reference_test(th10-mp-audio-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_stage_reference_test(th10-mp-stage-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_menu_reference_test(th10-mp-menu-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    th10_add_runtime_reference_test(th10-mp-runtime-references "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" TH_ENABLE_MULTIPLAYER_GAMEPLAY=1)
    add_executable(th10-mp-file-host tests/file-host-test.cpp web/cpp/sdl/FileHost.cpp)
    target_include_directories(th10-mp-file-host PRIVATE desktop)
    target_compile_definitions(th10-mp-file-host PRIVATE TH_NATIVE_PLATFORM=1 TH_ENABLE_MULTIPLAYER_GAMEPLAY=1 TH_ENABLE_NETPLAY=1 NOMINMAX WIN32_LEAN_AND_MEAN)
    target_link_libraries(th10-mp-file-host PRIVATE SDL3::SDL3)
    th10_configure_reference_test(th10-mp-file-host "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp" FALSE "${CMAKE_CURRENT_BINARY_DIR}/file-host-work")
    if(WIN32)
        set_property(TEST th10-mp-file-host APPEND PROPERTY ENVIRONMENT_MODIFICATION "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3>")
    endif()
endif()
