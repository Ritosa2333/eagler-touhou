cmake_minimum_required(VERSION 3.18)
project(native_device_checks LANGUAGES CXX)
enable_testing()
find_package(SDL3 3.2 CONFIG REQUIRED)
get_filename_component(root "${CMAKE_CURRENT_SOURCE_DIR}/../../.." ABSOLUTE)
function(device_check name)
    add_executable(${name} ${ARGN})
    target_compile_features(${name} PRIVATE cxx_std_17)
    target_include_directories(${name} PRIVATE "${root}/common/include")
    target_link_libraries(${name} PRIVATE SDL3::SDL3)
    if(MSVC)
        target_compile_options(${name} PRIVATE /UNDEBUG)
    else()
        target_compile_options(${name} PRIVATE -UNDEBUG)
    endif()
    add_test(NAME ${name} COMMAND ${name})
    set_tests_properties(${name} PROPERTIES TIMEOUT 15 ENVIRONMENT "SDL_AUDIO_DRIVER=dummy")
endfunction()

device_check(launcher-input launcher-input.cpp)
# Set TOUHOU_TEST_VOLUME_HOST to this executable when running the Flutter
# game_volume_session_test.dart suite. The fixture requires its save directory.
add_executable(launcher-volume ../launcher-volume.cpp)
target_compile_features(launcher-volume PRIVATE cxx_std_17)
target_include_directories(launcher-volume PRIVATE "${root}/common/include")
target_link_libraries(launcher-volume PRIVATE SDL3::SDL3)

set(th11 "${root}/ports/th11/web/cpp")
device_check(th11-device callback-audio.cpp "${th11}/sdl/AudioDevice.cpp"
    "${th11}/game/SoundEffects.cpp" "${th11}/game/EclResource.cpp")
target_include_directories(th11-device PRIVATE "${th11}")
target_compile_definitions(th11-device PRIVATE CHECK_TH11=1)
foreach(game IN ITEMS 15 17)
    set(cpp "${root}/ports/th${game}/web/cpp")
    device_check(th${game}-device callback-audio.cpp "${cpp}/sdl/AudioDevice.cpp"
        "${cpp}/game/SoundEffects.cpp" "${cpp}/game/MusicLayout.cpp" "${cpp}/game/MusicCommands.cpp")
    target_include_directories(th${game}-device PRIVATE "${cpp}")
    target_compile_definitions(th${game}-device PRIVATE CHECK_TH${game}=1)
endforeach()
set(th16 "${root}/ports/th16/web/cpp")
device_check(th16-device callback-audio.cpp "${th16}/sdl/AudioDevice.cpp"
    "${th16}/game/Sound.cpp" "${th16}/game/SoundTable.cpp" "${th16}/game/Music.cpp")
target_include_directories(th16-device PRIVATE "${th16}")
target_compile_definitions(th16-device PRIVATE TH16_HAS_SDL=1)

if(WIN32)
    set(th20 "${root}/ports/th20/web/cpp")
    device_check(th20-device queued-audio.cpp "${th20}/sdl/AudioHost.cpp")
    target_include_directories(th20-device PRIVATE "${th20}")
    target_compile_definitions(th20-device PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN TH_SDL3=1)
endif()

option(CHECK_TOUCH_DISPLAY "Render and hit-test the SDL touch layout on a GLES display" OFF)
if(CHECK_TOUCH_DISPLAY)
    find_package(Freetype REQUIRED)
    find_library(gles GLESv2 REQUIRED)
    set(imgui "${root}/common/third_party/imgui")
    device_check(native-touch native-touch.cpp
        "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_tables.cpp"
        "${imgui}/imgui_widgets.cpp" "${imgui}/imgui_freetype.cpp")
    target_include_directories(native-touch PRIVATE "${imgui}")
    # Feed phone insets to the desktop SDL driver while keeping the rendering
    # and event paths identical to those in the game.
    target_compile_definitions(native-touch PRIVATE SDL_GetWindowSafeArea=TestGetWindowSafeArea
        IMGUI_DISABLE_WIN32_FUNCTIONS
        TOUCH_FONT_PREFIX="${root}/native/assets/fonts/touch-sc")
    target_link_libraries(native-touch PRIVATE Freetype::Freetype "${gles}")
    include("${root}/common/cmake/NativeTouch.cmake")
    eagler_enable_desktop_touch(native-touch)
endif()
