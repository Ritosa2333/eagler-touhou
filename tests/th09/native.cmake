# Configure only on test builds, after the selected host has its dependencies.
set(TH09_TEST_DIR "${CMAKE_CURRENT_LIST_DIR}")
add_executable(th09_motion_extrapolation_test "${TH09_TEST_DIR}/web/cpp/motion-extrapolation.cpp")
target_include_directories(th09_motion_extrapolation_test PRIVATE web)
target_link_libraries(th09_motion_extrapolation_test PRIVATE th09_runtime)
if(MSVC)
    target_compile_options(th09_motion_extrapolation_test PRIVATE /UNDEBUG)
else()
    target_compile_options(th09_motion_extrapolation_test PRIVATE -UNDEBUG)
endif()
add_test(NAME th09.motion-extrapolation COMMAND th09_motion_extrapolation_test)

if(EAGLER_BUILD_SDL_HOST)
    # The root source suite also runs these replay tests on its Node host.
    find_program(TH09_TEST_NODE_EXECUTABLE NAMES node node.exe REQUIRED)
    add_test(NAME th09.versus-replay
        COMMAND "${TH09_TEST_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/../../tools/ports/required-tests.mjs"
                "${TH09_TEST_DIR}/server/replay-player.test.mjs"
                "${TH09_TEST_DIR}/server/replay-receipt.test.mjs")

    add_executable(th09_replay_end_test desktop/main.cpp "${TH09_TEST_DIR}/replay-end.cpp")
    target_include_directories(th09_replay_end_test PRIVATE desktop web)
    target_link_libraries(th09_replay_end_test PRIVATE th09_runtime SDL3::SDL3)
    eagler_configure_native_compiler(th09_replay_end_test)
    add_test(NAME th09.replay-end
        COMMAND "${TH09_TEST_NODE_EXECUTABLE}" "${TH09_TEST_DIR}/replay-end.mjs"
                "$<TARGET_FILE:th09_replay_end_test>" ${CMAKE_CROSSCOMPILING_EMULATOR})

    add_executable(th09_texture_rollback_test
        "${TH09_TEST_DIR}/texture-rollback.cpp" web/cpp/sdl/GraphicsDevice.cpp)
    if(NOT TH09_LIBDATACHANNEL_SOURCE)
        # Exercise the texture observer even when the ordinary game has no room SDK.
        if(NOT TARGET eagler::rollback)
            add_subdirectory("${EAGLER_COMMON_ROOT}" eagler-common EXCLUDE_FROM_ALL)
        endif()
        target_sources(th09_texture_rollback_test PRIVATE
            web/cpp/multiplayer/DynamicState.cpp web/cpp/multiplayer/WorldState.cpp)
        target_include_directories(th09_texture_rollback_test PRIVATE web/cpp/multiplayer)
    endif()
    target_include_directories(th09_texture_rollback_test PRIVATE web/cpp/sdl)
    target_link_libraries(th09_texture_rollback_test PRIVATE th09_runtime eagler::rollback SDL3::SDL3)
    eagler_link_native_gles(th09_texture_rollback_test TH09_GLES)
    eagler_configure_native_compiler(th09_texture_rollback_test)
    add_test(NAME th09.texture-rollback COMMAND th09_texture_rollback_test)
    if(TH09_LIBDATACHANNEL_SOURCE)
        add_executable(th09_room_lobby_test "${TH09_TEST_DIR}/room-lobby.cpp" desktop/RoomLobby.cpp desktop/Host.cpp)
        target_include_directories(th09_room_lobby_test PRIVATE desktop)
        target_compile_definitions(th09_room_lobby_test PRIVATE TH09_NATIVE_ROOM=1)
        target_link_libraries(th09_room_lobby_test PRIVATE eagler::native_room_services eagler::websocket_sdk SDL3::SDL3)
        eagler_configure_native_compiler(th09_room_lobby_test)
        add_test(NAME th09.room-lobby COMMAND th09_room_lobby_test)
        set_tests_properties(th09.room-lobby PROPERTIES TIMEOUT 30)

        add_executable(th09_spectator_stream_test "${TH09_TEST_DIR}/spectator-stream.cpp" desktop/SpectatorStream.cpp)
        target_include_directories(th09_spectator_stream_test PRIVATE desktop)
        target_link_libraries(th09_spectator_stream_test PRIVATE eagler::native_peer_transport eagler::websocket_sdk)
        add_test(NAME th09.spectator-stream COMMAND th09_spectator_stream_test)
        set_tests_properties(th09.spectator-stream PROPERTIES TIMEOUT 30)
        find_package(Threads REQUIRED)
        add_executable(th09_replay_delivery_test "${TH09_TEST_DIR}/replay-delivery.cpp" desktop/MatchReplayUpload.cpp)
        target_include_directories(th09_replay_delivery_test PRIVATE desktop)
        target_link_libraries(th09_replay_delivery_test PRIVATE Threads::Threads eagler::netplay_headers nlohmann_json::nlohmann_json)
        add_test(NAME th09.replay-delivery COMMAND th09_replay_delivery_test)
        set_tests_properties(th09.replay-delivery PROPERTIES TIMEOUT 30)
        if(EAGLER_COMMON_NATIVE_WEBRTC)
            add_executable(th09_room_services_test "${TH09_TEST_DIR}/room-services-driver.cpp" desktop/MatchReplayUpload.cpp)
            target_include_directories(th09_room_services_test PRIVATE desktop)
            target_compile_definitions(th09_room_services_test PRIVATE TH09_NATIVE_ROOM=1)
            target_link_libraries(th09_room_services_test PRIVATE
                eagler::native_peer_transport eagler::native_http nlohmann_json::nlohmann_json LibDataChannel::LibDataChannel)
            if(MSVC)
                target_compile_options(th09_room_services_test PRIVATE /utf-8)
            endif()
            find_program(TH09_TEST_OPENSSL NAMES openssl openssl.exe HINTS "${OPENSSL_ROOT_DIR}/bin" REQUIRED)
            add_test(NAME th09.room-services
                COMMAND "${TH09_TEST_NODE_EXECUTABLE}" "${TH09_TEST_DIR}/room-services.mjs"
                    "$<TARGET_FILE:th09_room_services_test>" "${TH09_TEST_OPENSSL}" ${CMAKE_CROSSCOMPILING_EMULATOR})
            set_tests_properties(th09.room-services PROPERTIES TIMEOUT 180)
        endif()
    endif()
endif()
