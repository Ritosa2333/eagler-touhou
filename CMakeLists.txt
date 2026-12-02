cmake_minimum_required(VERSION 3.27)
project(th14_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

find_package(SDL3 3.2 CONFIG REQUIRED)
find_package(SDL3_ttf CONFIG REQUIRED)
find_package(Threads REQUIRED)

include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(runtime runtimes/th12)
set(cpp "${runtime}/th12_web/cpp")
file(GLOB runtime_sources CONFIGURE_DEPENDS "${cpp}/game/*.cpp" "${cpp}/sdl/*.cpp")
add_executable(th14 desktop/Main.cpp "${runtime}/portable/sdl/Renderer.cpp" ${runtime_sources})
target_compile_definitions(th14 PRIVATE
    PORT_TITLE=14 TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1
    TH14_CPP_BOOT_WORKER=1 TH14_CPP_STAGE_WORKER=1 TH14_CPP_STAGE_DECODE=1 TH14_CPP_STAGE_RESOURCE_HANDSHAKE=1
    NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(th14 PRIVATE "${cpp}" "../../common/include")
target_link_libraries(th14 PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf Threads::Threads)
eagler_link_native_gles(th14 TH14_GLES)
eagler_configure_native_compiler(th14)
eagler_install_native_runtime(th14)


include(CTest)
if(BUILD_TESTING)
    add_executable(th14-script-references tests/native/script-reference-test.cpp "${cpp}/game/EclResource.cpp"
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

    add_executable(th14-music-prepare tests/native/music-prepare-test.cpp)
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
