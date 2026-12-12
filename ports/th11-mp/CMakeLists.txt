cmake_minimum_required(VERSION 3.27)
project(th11_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
find_package(Freetype REQUIRED)
include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(TH11_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")
include("${EAGLER_COMMON_ROOT}/cmake/NativeRoomDependencies.cmake")
eagler_add_native_room_dependencies("${EAGLER_COMMON_ROOT}" "${TH11_LIBDATACHANNEL_SOURCE}")
set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
file(GLOB runtime_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/sdl/*.cpp web/cpp/multiplayer/*.cpp)
list(FILTER runtime_sources EXCLUDE REGEX "/ThpracUi[.]cpp$")
add_executable(th11-mp desktop/Main.cpp portable/sdl/Renderer.cpp ${runtime_sources}
    "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
    "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
target_compile_definitions(th11-mp PRIVATE TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH11_MULTIPLAYER=1 TH11_NATIVE_ROOM=1 TH11_DEVELOPMENT_HARNESS=0
    NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
target_include_directories(th11-mp PRIVATE desktop web/cpp/multiplayer "${imgui}")
target_link_libraries(th11-mp PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf Freetype::Freetype
    eagler::native_peer_transport eagler::session_channel eagler::input_replay eagler::rollback
    nlohmann_json::nlohmann_json)

eagler_link_native_gles(th11-mp TH11_GLES)
eagler_configure_native_compiler(th11-mp)
eagler_configure_native_identity(th11-mp desktop/Main.cpp th11mp)

eagler_install_native_runtime(th11-mp)
