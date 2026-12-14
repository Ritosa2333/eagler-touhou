cmake_minimum_required(VERSION 3.27)
project(mp_host_input LANGUAGES CXX)
find_package(SDL3 3.2 CONFIG REQUIRED)
enable_testing()

# Standalone integration tests require the monorepo and a desktop GL driver.
# Keep the game sources out of the independently exportable common suite.
add_executable(mp-host-input ../mp-host-input.cpp)
target_compile_features(mp-host-input PRIVATE cxx_std_17)
target_include_directories(mp-host-input PRIVATE ../../../common/include)
target_link_libraries(mp-host-input PRIVATE SDL3::SDL3)
foreach(mode mapped cancel-z cancel-x default unmapped)
    foreach(order early late)
        add_test(NAME host-input.${mode}.${order} COMMAND mp-host-input ${mode} ${order})
        if(WIN32 AND TARGET SDL3::SDL3-shared)
            set_tests_properties(host-input.${mode}.${order} PROPERTIES
                ENVIRONMENT_MODIFICATION "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3-shared>")
        endif()
    endforeach()
endforeach()
