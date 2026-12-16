include_guard(GLOBAL)

function(eagler_test_launcher_room game header setup module)
    set(target "${game}-mp-launcher-check")
    string(TOUPPER "${game}" game_prefix)
    find_program(EAGLER_NODE_EXECUTABLE NAMES node node.exe REQUIRED)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/launcher-room-check.cpp" "${setup}" ${ARGN})
    target_include_directories(${target} PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}/src")
    target_compile_definitions(${target} PRIVATE ${game_prefix}_MULTIPLAYER=1 NOMINMAX WIN32_LEAN_AND_MEAN
        LAUNCHER_HEADER="${header}" LAUNCHER_GAME=${game})
    target_link_libraries(${target} PRIVATE eagler::native_runtime eagler::native_room_services nlohmann_json::nlohmann_json)
    eagler_configure_native_compiler(${target})
    add_test(NAME ${game}-mp.launcher-room COMMAND "${EAGLER_NODE_EXECUTABLE}"
        "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/launcher-room-check.mjs" "$<TARGET_FILE:${target}>" "${module}" "${game}mp")
endfunction()
