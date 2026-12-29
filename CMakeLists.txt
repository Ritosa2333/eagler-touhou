cmake_minimum_required(VERSION 3.21)
project(th128_mp LANGUAGES CXX)

include(../th128/portable/NativeCore.cmake)
file(GLOB_RECURSE normal_inputs CONFIGURE_DEPENDS "${th128_normal}/src/*")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${normal_inputs}
    "${CMAKE_CURRENT_SOURCE_DIR}/tools/project-coop-core.mjs"
    "${CMAKE_CURRENT_SOURCE_DIR}/native/world-coop.patch")

# Reapply against the current normal sources. Copying unchanged files with
# COPY_FILE preserves object dependencies across incremental builds.
execute_process(COMMAND "${TH128_NODE}" tools/project-coop-core.mjs "${CMAKE_CURRENT_BINARY_DIR}"
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" OUTPUT_VARIABLE stage COMMAND_ERROR_IS_FATAL ANY)
# Node returns a native Windows path. Compare its parent in CMake's path format.
cmake_path(CONVERT "${stage}" TO_CMAKE_PATH_LIST stage)
cmake_path(GET stage PARENT_PATH stage_parent)
cmake_path(GET stage FILENAME stage_name)
if(NOT stage_parent STREQUAL CMAKE_CURRENT_BINARY_DIR OR NOT stage_name MATCHES "^compile-[a-zA-Z0-9]+$"
    OR NOT EXISTS "${stage}/src/runtime/WorldExports.cpp")
    message(FATAL_ERROR "No valid cooperative source projection in this build directory")
endif()
set(projected "${CMAKE_CURRENT_BINARY_DIR}/coop")
file(GLOB_RECURSE units RELATIVE "${stage}" "${stage}/src/*")
file(GLOB_RECURSE previous RELATIVE "${projected}" "${projected}/src/*")
foreach(unit IN LISTS units)
    get_filename_component(parent "${projected}/${unit}" DIRECTORY)
    file(MAKE_DIRECTORY "${parent}")
    file(COPY_FILE "${stage}/${unit}" "${projected}/${unit}" ONLY_IF_DIFFERENT)
endforeach()
foreach(unit IN LISTS previous)
    if(NOT unit IN_LIST units)
        file(REMOVE "${projected}/${unit}")
    endif()
endforeach()
file(REMOVE_RECURSE "${stage}")

th128_add_core(th128mp_runtime "${projected}")
target_include_directories(th128mp_runtime PRIVATE native)
th128_test_core(th128mp_runtime TH128_TEST_COOP)
