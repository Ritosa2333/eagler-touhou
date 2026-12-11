include_guard(GLOBAL)

function(eagler_add_room_chat target)
    set(common "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/..")
    set(generated "${CMAKE_CURRENT_BINARY_DIR}/${target}-room-chat")
    file(MAKE_DIRECTORY "${generated}")
    set(header "${generated}/NativeQuickChat.hpp")
    set(contract "${common}/contracts/multiplayer-quick-chat.mjs")
    set(generator "${common}/tools/generate-native-quick-chat.mjs")
    find_program(EAGLER_NODE_EXECUTABLE NAMES node node.exe REQUIRED)
    add_custom_command(OUTPUT "${header}"
        COMMAND "${EAGLER_NODE_EXECUTABLE}" "${generator}" "${contract}" "${header}" "eagler::overlay"
        DEPENDS "${generator}" "${contract}" VERBATIM)
    target_sources(${target} PRIVATE
        "${common}/src/overlay/RoomChat.cpp"
        "${common}/src/overlay/NativeRoomChat.cpp"
        "${header}")
    target_include_directories(${target} PRIVATE "${generated}")
endfunction()
