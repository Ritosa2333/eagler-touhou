cmake_minimum_required(VERSION 3.27)
project(th14_mp_desktop LANGUAGES C CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

include("../../common/cmake/NativeCompiler.cmake")
option(BUILD_TESTING "Build the game tests" OFF)
option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)

find_package(Threads REQUIRED)

set(runtime runtimes/th12)
set(cpp "${runtime}/th12_web/cpp")
file(GLOB game_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp")
add_library(th14mp_runtime STATIC ${game_sources}
    "${cpp}/multiplayer/BattleImageTh14.cpp" "${cpp}/multiplayer/RoomSetupTh14.cpp")
target_compile_definitions(th14mp_runtime PUBLIC
    PORT_TITLE=14 TH14_MULTIPLAYER=1 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH14_CPP_BOOT_WORKER=1 TH14_CPP_STAGE_WORKER=1 TH14_CPP_STAGE_DECODE=1 TH14_CPP_STAGE_RESOURCE_HANDSHAKE=1
    NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th14mp_runtime PUBLIC "${cpp}" "${cpp}/multiplayer" "../../common/include")
target_link_libraries(th14mp_runtime PUBLIC Threads::Threads)
eagler_configure_native_compiler(th14mp_runtime)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang" AND NOT MSVC)
    target_compile_options(th14mp_runtime PUBLIC -fsigned-char)
elseif(MSVC)
    target_compile_options(th14mp_runtime PUBLIC "/FI${CMAKE_CURRENT_SOURCE_DIR}/${cpp}/game/MsvcCompat.hpp")
endif()

if(EAGLER_BUILD_SDL_HOST)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf CONFIG REQUIRED)
    include("../../common/cmake/NativeGles.cmake")
    include("../../common/cmake/NativeRuntime.cmake")

    set(TH14_LIBDATACHANNEL_SOURCE "" CACHE PATH "Optional libdatachannel source with dependencies")
    include("${CMAKE_CURRENT_SOURCE_DIR}/../../common/cmake/NativeRoomDependencies.cmake")
    eagler_add_native_room_dependencies("${CMAKE_CURRENT_SOURCE_DIR}/../../common" "${TH14_LIBDATACHANNEL_SOURCE}")
else()
    add_subdirectory("../../common" eagler-common EXCLUDE_FROM_ALL)
endif()
target_link_libraries(th14mp_runtime PUBLIC eagler::session_channel eagler::input_replay)

if(EAGLER_BUILD_SDL_HOST)
    file(GLOB platform_sources CONFIGURE_DEPENDS "${cpp}/sdl/*.cpp")
    add_executable(th14-mp desktop/Main.cpp ../th14/desktop/Launch.cpp "${runtime}/portable/sdl/Renderer.cpp"
        "../../common/platform/native/netplay/RoomHost.cpp"
        "${cpp}/multiplayer/RoomTh14.cpp" ${platform_sources})
    target_compile_definitions(th14-mp PRIVATE TH14_NATIVE_ROOM=1)
    target_link_libraries(th14-mp PRIVATE th14mp_runtime SDL3::SDL3 SDL3_ttf::SDL3_ttf
        eagler::native_peer_transport nlohmann_json::nlohmann_json)
    if(WIN32)
        target_link_libraries(th14-mp PRIVATE psapi)
    endif()
    eagler_link_native_gles(th14-mp TH14_GLES)
    eagler_configure_native_compiler(th14-mp)
    eagler_configure_native_identity(th14-mp desktop/Main.cpp th14mp)
    eagler_install_native_runtime(th14-mp FONTS)
endif()

if(BUILD_TESTING)
    enable_testing()
    include("../../tests/th14/native.cmake")
endif()
