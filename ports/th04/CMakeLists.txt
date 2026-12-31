cmake_minimum_required(VERSION 3.20)
project(th04_port LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Locate SDL3 SDK (override via -DTH04_SDL3_ROOT=... or env TH04_SDL3_ROOT)
set(_TH04_DEFAULT_SDL3_ROOT "")
if (DEFINED ENV{TH04_SDL3_ROOT} AND NOT "$ENV{TH04_SDL3_ROOT}" STREQUAL "")
    set(_TH04_DEFAULT_SDL3_ROOT "$ENV{TH04_SDL3_ROOT}")
elseif (EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/third_party/SDL3-3.4.22/x86_64-w64-mingw32/lib/cmake/SDL3/SDL3Config.cmake")
    set(_TH04_DEFAULT_SDL3_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/SDL3-3.4.22/x86_64-w64-mingw32")
endif()
set(TH04_SDL3_ROOT "${_TH04_DEFAULT_SDL3_ROOT}" CACHE PATH "Path to SDL3 prefix (optional if SDL3 is installed on system)")
if (TH04_SDL3_ROOT AND EXISTS "${TH04_SDL3_ROOT}/lib/cmake/SDL3/SDL3Config.cmake")
    list(APPEND CMAKE_PREFIX_PATH "${TH04_SDL3_ROOT}")
endif()
find_package(SDL3 REQUIRED)

set(STAGED_DIR "${CMAKE_CURRENT_BINARY_DIR}/staged")

# Stage Shift-JIS strings -> octal escapes and normalize includes + portable guards
find_program(NODE_EXECUTABLE NAMES node REQUIRED)
# Staging runs at configure time: source edits must invalidate configuration,
# otherwise `cmake --build` silently compiles stale copies under build/staged.
file(GLOB_RECURSE STAGING_INPUTS CONFIGURE_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/Game/*"
    "${CMAKE_CURRENT_SOURCE_DIR}/gameLib/*"
    "${CMAKE_CURRENT_SOURCE_DIR}/portable/*"
    "${CMAKE_CURRENT_SOURCE_DIR}/scripts/prepare-source.mjs"
)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${STAGING_INPUTS})
execute_process(
    COMMAND "${NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/scripts/prepare-source.mjs" --out "${STAGED_DIR}"
    RESULT_VARIABLE STAGE_RC
)
if (NOT STAGE_RC EQUAL 0)
    message(FATAL_ERROR "prepare-source.mjs failed with exit code ${STAGE_RC}")
endif()

# Collect Game/, gameLib/, portable/ sources matching ports/th05/scripts/build-eagler.mjs
file(GLOB_RECURSE ENGINE_SOURCES
    "${STAGED_DIR}/Game/*.cpp"
    "${STAGED_DIR}/gameLib/*.cpp"
    "${STAGED_DIR}/portable/*.cpp"
)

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

set(FILTERED_ENGINE_SOURCES)
foreach(SRC ${ENGINE_SOURCES})
    file(RELATIVE_PATH REL "${STAGED_DIR}" "${SRC}")
    string(REPLACE "\\" "/" REL "${REL}")
    list(FIND EXCLUDED_REL "${REL}" IDX)
    if (IDX EQUAL -1)
        list(APPEND FILTERED_ENGINE_SOURCES "${SRC}")
    endif()
endforeach()

list(APPEND FILTERED_ENGINE_SOURCES
    "${STAGED_DIR}/third_party/imgui/imgui.cpp"
    "${STAGED_DIR}/third_party/imgui/imgui_draw.cpp"
    "${STAGED_DIR}/third_party/imgui/imgui_tables.cpp"
    "${STAGED_DIR}/third_party/imgui/imgui_widgets.cpp"
)

add_library(th04_engine STATIC ${FILTERED_ENGINE_SOURCES})
option(TH04_DETAIL_AUDIT "Instrument desktop rendering for the offline retail audit" OFF)
if(TH04_DETAIL_AUDIT)
    target_compile_definitions(th04_engine PRIVATE TH04_DETAIL_AUDIT=1)
endif()
target_include_directories(th04_engine PRIVATE
    "${STAGED_DIR}"
    "${STAGED_DIR}/portable/shims"
    "${STAGED_DIR}/third_party/imgui"
    "${CMAKE_CURRENT_SOURCE_DIR}/desktop"
)
target_compile_definitions(th04_engine PRIVATE
    TH04_PORTABLE=1
    IMGUI_DISABLE_WIN32_FUNCTIONS=1
    IMGUI_DISABLE_WIN32_DEFAULT_IME_FUNCTIONS=1
)
target_compile_options(th04_engine PRIVATE
    -O2
    -fno-strict-aliasing
    -ffp-contract=off
    -Wno-write-strings
    -Wno-unused-parameter
    -Wno-unused-variable
    -Wno-sign-compare
    -Wno-class-memaccess
    -include "${STAGED_DIR}/portable/Platform.hpp"
)

# Desktop SDL3 + OpenGL + YM2608 Audio + Win32 GDI Dynamic Font Host (compiled cleanly without Platform.hpp shims)
set(TH04_DESKTOP_SOURCES
    desktop/desktop_host.cpp
    desktop/opna_chip.cpp
    desktop/pmd_synth.cpp
    desktop/audio_driver.cpp
)
add_executable(th04-port ${TH04_DESKTOP_SOURCES})
target_include_directories(th04-port PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/desktop")
target_link_libraries(th04-port PRIVATE th04_engine SDL3::SDL3)
if (WIN32)
    target_link_libraries(th04-port PRIVATE opengl32 gdi32)
    if (NOT MSVC)
        target_link_options(th04-port PRIVATE -municode -static-libgcc -static-libstdc++)
    endif()
    if (TH04_SDL3_ROOT AND EXISTS "${TH04_SDL3_ROOT}/bin/SDL3.dll")
        add_custom_command(TARGET th04-port POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_if_different
                "${TH04_SDL3_ROOT}/bin/SDL3.dll"
                "$<TARGET_FILE_DIR:th04-port>/SDL3.dll"
        )
    endif()
    if (MINGW)
        get_filename_component(MINGW_BIN_DIR "${CMAKE_CXX_COMPILER}" DIRECTORY)
        if (EXISTS "${MINGW_BIN_DIR}/libwinpthread-1.dll")
            add_custom_command(TARGET th04-port POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${MINGW_BIN_DIR}/libwinpthread-1.dll"
                    "$<TARGET_FILE_DIR:th04-port>/libwinpthread-1.dll"
            )
        endif()
    endif()
endif()

# Optional retail-asset probe. Keep the platform shim and test flags local.
if(MINGW)
    add_executable(th04-round2 EXCLUDE_FROM_ALL ${TH04_DESKTOP_SOURCES} tools/round2_runtime.cpp)
    target_compile_definitions(th04-round2 PRIVATE TH04_ROUND2_TEST=1)
    target_include_directories(th04-round2 PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/desktop")
    set_source_files_properties(tools/round2_runtime.cpp PROPERTIES
        INCLUDE_DIRECTORIES "$<TARGET_PROPERTY:th04_engine,INCLUDE_DIRECTORIES>"
        COMPILE_DEFINITIONS "$<TARGET_PROPERTY:th04_engine,COMPILE_DEFINITIONS>"
        COMPILE_OPTIONS "-UNDEBUG;-fno-access-control")
    target_link_libraries(th04-round2 PRIVATE th04_engine SDL3::SDL3 opengl32 gdi32)
    target_link_options(th04-round2 PRIVATE -static-libgcc -static-libstdc++)
    add_dependencies(th04-round2 th04-port)
endif()
