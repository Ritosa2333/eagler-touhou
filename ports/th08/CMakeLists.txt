cmake_minimum_required(VERSION 3.27)
project(th08_desktop LANGUAGES C CXX)
include("../../common/cmake/NativeCompiler.cmake")

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use the existing Web runtime build script.")
endif()

option(EAGLER_BUILD_SDL_HOST "Build the native SDL desktop application" ON)
if(EAGLER_BUILD_SDL_HOST)
    include("../../common/cmake/NativeRuntime.cmake")
    include("../../common/cmake/NativeGles.cmake")
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    if(NOT TARGET SDL3_ttf::SDL3_ttf)
        find_package(SDL3_ttf CONFIG REQUIRED)
    endif()
    if(NOT ANDROID)
        find_package(RtMidi 6.1 CONFIG REQUIRED)
        find_package(Threads REQUIRED)
    endif()
    set(TH08_FREETYPE_SOURCE "" CACHE PATH "Optional FreeType source directory")
    if(TH08_FREETYPE_SOURCE)
        add_subdirectory("${TH08_FREETYPE_SOURCE}" freetype EXCLUDE_FROM_ALL)
        set(freetype_target freetype)
    else()
        if(NOT TARGET Freetype::Freetype)
            find_package(Freetype REQUIRED)
        endif()
        set(freetype_target Freetype::Freetype)
    endif()
endif()

option(TH08_ENABLE_THCRAP "Enable offline language packs" ON)
set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")
set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")

file(GLOB game_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp)
list(FILTER game_sources EXCLUDE REGEX "/(RuntimeExports|LocalizationStub)\\.cpp$")
if(NOT TH08_ENABLE_THCRAP)
    list(FILTER game_sources EXCLUDE REGEX "/Localization\\.cpp$")
    list(APPEND game_sources web/cpp/game/LocalizationStub.cpp)
endif()

add_library(th08_runtime STATIC ${game_sources} web/cpp/third_party/softfloat.c)
target_compile_features(th08_runtime PUBLIC c_std_11 cxx_std_17)
target_compile_definitions(th08_runtime PUBLIC TH_NATIVE_PLATFORM=1)
if(WIN32)
    target_compile_definitions(th08_runtime PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()
if(TH08_ENABLE_THCRAP)
    target_compile_definitions(th08_runtime PUBLIC TH_ENABLE_THCRAP=1)
endif()
set_property(SOURCE web/cpp/third_party/softfloat.c APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
target_include_directories(th08_runtime PUBLIC web/cpp/game "${EAGLER_COMMON_ROOT}/include" PRIVATE portable/sdl)
eagler_configure_native_compiler(th08_runtime)

if(EAGLER_BUILD_SDL_HOST)
    if(ANDROID)
        add_library(th08 SHARED)
        set_property(TARGET th08 PROPERTY EAGLER_ANDROID_LICENSES "")
        target_link_libraries(th08 PRIVATE eagler_android_imgui)
    else()
        include("${EAGLER_COMMON_ROOT}/cmake/NativeTouch.cmake")
        add_executable(th08)
        eagler_enable_desktop_touch(th08)
        target_sources(th08 PRIVATE desktop/Midi.cpp
            "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
            "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
    endif()
    target_sources(th08 PRIVATE
        desktop/Main.cpp
        portable/sdl/Renderer.cpp
        web/cpp/platform/BrowserRuntime.cpp
        web/cpp/platform/GameAudioManager.cpp
        web/cpp/platform/ResourceManager.cpp
        web/cpp/sdl/AudioHost.cpp
        web/cpp/sdl/FileHost.cpp
        web/cpp/sdl/FontHost.cpp
        web/cpp/sdl/GameHost.cpp
        web/cpp/sdl/GraphicsHost.cpp
        web/cpp/sdl/ThpracUi.cpp
    )
    target_compile_features(th08 PRIVATE c_std_11 cxx_std_17)
    target_compile_definitions(th08 PRIVATE TH_SDL3=1 NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
    eagler_configure_native_compiler(th08)
    set_property(SOURCE desktop/Main.cpp APPEND PROPERTY INCLUDE_DIRECTORIES "${CMAKE_CURRENT_SOURCE_DIR}/web/cpp/sdl")
    target_include_directories(th08 PRIVATE desktop portable/sdl "${EAGLER_COMMON_ROOT}/include" "${imgui}")
    target_link_libraries(th08 PRIVATE "$<LINK_LIBRARY:WHOLE_ARCHIVE,th08_runtime>"
        SDL3::SDL3 SDL3_ttf::SDL3_ttf)
    eagler_link_native_gles(th08 TH08_GLES)
    if(NOT ANDROID)
        target_link_libraries(th08 PRIVATE RtMidi::rtmidi Threads::Threads "${freetype_target}")
        install(FILES "${EAGLER_COMMON_ROOT}/third_party/rtmidi/LICENSE"
            DESTINATION share/licenses/rtmidi COMPONENT NativeRuntime)
        eagler_configure_native_receipt(th08 th08)
        eagler_install_native_runtime(th08 FONTS)
    endif()
endif()
