cmake_minimum_required(VERSION 3.20)
project(uth05 LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
find_package(SDL3 CONFIG REQUIRED)
find_package(Python3 COMPONENTS Interpreter REQUIRED)
set(STAGED_DIR "${CMAKE_CURRENT_BINARY_DIR}/staged")
file(GLOB_RECURSE INPUTS CONFIGURE_DEPENDS RELATIVE "${CMAKE_CURRENT_SOURCE_DIR}"
    Game/* gameLib/* portable/* third_party/imgui/*)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${INPUTS} scripts/prepare-web-source.py)
execute_process(COMMAND "${Python3_EXECUTABLE}" scripts/prepare-web-source.py --out "${STAGED_DIR}"
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" COMMAND_ERROR_IS_FATAL ANY)

set(ENGINE)
set(PRACTICE)
foreach(src IN LISTS INPUTS)
    if(src MATCHES "^Game/Practice/.*[.]cpp$")
        list(APPEND PRACTICE "${STAGED_DIR}/${src}")
    elseif(src MATCHES "^(Game|gameLib|portable)/.*[.]cpp$" OR src MATCHES "^third_party/imgui/imgui(_draw|_tables|_widgets)?[.]cpp$")
        list(APPEND ENGINE "${STAGED_DIR}/${src}")
    endif()
endforeach()
set(EXCLUDED_REL
    "Game/Game.cpp"
    "gameLib/Window/GameWindow.cpp"
    "gameLib/Graphic/GLContext.cpp"
    "gameLib/Input/KeyInputDI.cpp"
    "gameLib/PMDPlayer/PMDPlayer.cpp"
    "gameLib/SE/SoundEffect.cpp"
    "gameLib/Graphic/PC98Font.cpp"
    "gameLib/CommonFunction/CommonFunctionSystem.cpp"
)

foreach(src IN LISTS EXCLUDED_REL)
    list(REMOVE_ITEM ENGINE "${STAGED_DIR}/${src}")
endforeach()
add_library(th05_practice OBJECT ${PRACTICE})
add_library(engine STATIC ${ENGINE} $<TARGET_OBJECTS:th05_practice>)
foreach(target IN ITEMS th05_practice engine)
    target_include_directories(${target} PRIVATE "${STAGED_DIR}" "${STAGED_DIR}/portable/shims"
        "${STAGED_DIR}/third_party/imgui" desktop ../../common/include)
    target_compile_definitions(${target} PRIVATE TH05_PORTABLE IMGUI_DISABLE_WIN32_FUNCTIONS IMGUI_DISABLE_WIN32_DEFAULT_IME_FUNCTIONS)
    target_compile_options(${target} PRIVATE -O2 -fno-strict-aliasing -ffp-contract=off -Wno-write-strings
        -include "${STAGED_DIR}/portable/Platform.hpp")
endforeach()

add_executable(uth05 WIN32 desktop/desktop_host.cpp desktop/audio_driver.cpp desktop/opna_chip.cpp desktop/pmd_synth.cpp)
target_link_libraries(uth05 PRIVATE engine SDL3::SDL3 opengl32 gdi32)
target_link_options(uth05 PRIVATE -static-libgcc -static-libstdc++)
add_custom_command(TARGET uth05 POST_BUILD COMMAND ${CMAKE_COMMAND} -E copy_if_different
    "$<TARGET_FILE:SDL3::SDL3>" "$<TARGET_FILE_DIR:uth05>")

# The shared compatibility filename contains Ume Gothic TrueType, not a TTC.
set(FONT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../common/fonts")
configure_file("${FONT_DIR}/msgothic.ttc" ume-tgo4.ttf COPYONLY)
configure_file("${FONT_DIR}/Umefont.LICENSE.html" Umefont.LICENSE.html COPYONLY)
