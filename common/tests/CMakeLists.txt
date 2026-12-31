# Assertions are executable test contracts, including fixture setup. Release
# builds must not compile them out and then mutate uninitialized test buffers.
# Keep this option scoped to test targets; production consumers are unchanged.
if(MSVC)
    add_compile_options(/UNDEBUG)
else()
    add_compile_options(-UNDEBUG)
endif()

if(TARGET SDL3::SDL3 AND NOT EMSCRIPTEN)
    add_executable(eagler_common_android_surface_test android-surface-test.cpp)
    target_compile_features(eagler_common_android_surface_test PRIVATE cxx_std_17)
    target_include_directories(eagler_common_android_surface_test PRIVATE ../include)
    target_link_libraries(eagler_common_android_surface_test PRIVATE SDL3::SDL3)
    add_test(NAME eagler-common.android-surface COMMAND eagler_common_android_surface_test)

    add_executable(eagler_common_sdl_callback_launch_test sdl-callback-launch-test.cpp)
    target_compile_features(eagler_common_sdl_callback_launch_test PRIVATE cxx_std_17)
    target_include_directories(eagler_common_sdl_callback_launch_test PRIVATE ../include)
    target_link_libraries(eagler_common_sdl_callback_launch_test PRIVATE SDL3::SDL3)
    add_test(NAME eagler-common.sdl-callback-launch COMMAND eagler_common_sdl_callback_launch_test)

    add_executable(eagler_common_sdl_recording_test sdl-recording-test.cpp)
    target_compile_features(eagler_common_sdl_recording_test PRIVATE cxx_std_17)
    target_link_libraries(eagler_common_sdl_recording_test PRIVATE eagler::netplay_headers SDL3::SDL3)
    add_test(NAME eagler-common.sdl-recording COMMAND eagler_common_sdl_recording_test)

    add_executable(eagler_common_replay_selection_test replay-selection-test.cpp)
    target_compile_features(eagler_common_replay_selection_test PRIVATE cxx_std_17)
    target_link_libraries(eagler_common_replay_selection_test PRIVATE eagler::netplay_headers SDL3::SDL3)
    add_test(NAME eagler-common.replay-selection COMMAND eagler_common_replay_selection_test)

    add_executable(eagler_common_launcher_keyboard_test launcher-keyboard-test.cpp)
    target_compile_features(eagler_common_launcher_keyboard_test PRIVATE cxx_std_17)
    target_include_directories(eagler_common_launcher_keyboard_test PRIVATE ../include)
    target_link_libraries(eagler_common_launcher_keyboard_test PRIVATE SDL3::SDL3)
    add_test(NAME eagler-common.launcher-keyboard COMMAND eagler_common_launcher_keyboard_test)
    if(WIN32)
        add_executable(eagler_common_windows_sdl_lifetime_test windows-sdl-lifetime-test.cpp)
        target_compile_features(eagler_common_windows_sdl_lifetime_test PRIVATE cxx_std_17)
        target_link_libraries(eagler_common_windows_sdl_lifetime_test PRIVATE SDL3::SDL3)
        add_test(NAME eagler-common.windows-sdl-lifetime COMMAND eagler_common_windows_sdl_lifetime_test)
    endif()
endif()

if(TARGET eagler::native_udp_transport)
    add_executable(eagler_common_native_udp_test native-udp-test.cpp)
    target_include_directories(eagler_common_native_udp_test SYSTEM PRIVATE "${eagler_enet_SOURCE_DIR}/include")
    target_link_libraries(eagler_common_native_udp_test PRIVATE eagler::native_udp_transport enet)
    add_test(NAME eagler-common.native-udp COMMAND eagler_common_native_udp_test)
endif()

if(TARGET eagler::native_webrtc)
    add_executable(eagler_common_native_peer_test native-peer-test.cpp)
    target_include_directories(eagler_common_native_peer_test PRIVATE ../transport/webrtc)
    target_link_libraries(eagler_common_native_peer_test PRIVATE eagler::native_webrtc LibDataChannel::LibDataChannel)
    add_test(NAME eagler-common.native-peer COMMAND eagler_common_native_peer_test)
    set_tests_properties(eagler-common.native-peer PROPERTIES TIMEOUT 30)
endif()

if(EAGLER_COMMON_NATIVE_ROOM)
    add_executable(eagler_common_native_room_abandon_test native-room-abandon-test.cpp)
    target_compile_features(eagler_common_native_room_abandon_test PRIVATE cxx_std_17)
    target_link_libraries(eagler_common_native_room_abandon_test PRIVATE nlohmann_json::nlohmann_json)
    add_test(NAME eagler-common.native-room-abandon COMMAND eagler_common_native_room_abandon_test)

    add_executable(eagler_common_native_room_handoff_test native-room-handoff-test.cpp)
    target_include_directories(eagler_common_native_room_handoff_test SYSTEM PRIVATE "${eagler_enet_SOURCE_DIR}/include")
    target_link_libraries(eagler_common_native_room_handoff_test PRIVATE eagler::native_peer_transport eagler::websocket_sdk enet)
    add_test(NAME eagler-common.native-room-handoff COMMAND eagler_common_native_room_handoff_test)
    set_tests_properties(eagler-common.native-room-handoff PROPERTIES TIMEOUT 30)

    add_executable(eagler_common_native_room_lifecycle_test native-room-lifecycle-test.cpp)
    target_link_libraries(eagler_common_native_room_lifecycle_test PRIVATE eagler::native_peer_transport eagler::websocket_sdk)
    target_compile_definitions(eagler_common_native_room_lifecycle_test PRIVATE EXPECT_WEBRTC=$<BOOL:${EAGLER_COMMON_NATIVE_WEBRTC}>)
    add_test(NAME eagler-common.native-room-lifecycle COMMAND eagler_common_native_room_lifecycle_test)
    set_tests_properties(eagler-common.native-room-lifecycle PROPERTIES TIMEOUT 25)
endif()

if(EAGLER_COMMON_NATIVE_ROOM AND TARGET eagler::native_webrtc)
    add_executable(eagler_common_native_stage_transport_test native-stage-transport-test.cpp)
    target_include_directories(eagler_common_native_stage_transport_test PRIVATE ../transport/webrtc)
    target_link_libraries(eagler_common_native_stage_transport_test PRIVATE eagler::native_peer_transport LibDataChannel::LibDataChannel)
    add_test(NAME eagler-common.native-stage-transport COMMAND eagler_common_native_stage_transport_test)
    set_tests_properties(eagler-common.native-stage-transport PROPERTIES TIMEOUT 60)
endif()

if(TARGET eagler::native_room_services)
    add_executable(eagler_common_native_lobby_test native-lobby-test.cpp)
    target_link_libraries(eagler_common_native_lobby_test PRIVATE eagler::native_room_services eagler::websocket_sdk)
    add_test(NAME eagler-common.native-lobby COMMAND eagler_common_native_lobby_test)
    set_tests_properties(eagler-common.native-lobby PROPERTIES TIMEOUT 30)
endif()

add_executable(eagler_common_thprac_test thprac-test.cpp)
target_link_libraries(eagler_common_thprac_test PRIVATE eagler::thprac)
add_test(NAME eagler-common.thprac COMMAND eagler_common_thprac_test)

add_executable(eagler_common_thprac_pointer_test thprac-pointer-test.cpp)
target_link_libraries(eagler_common_thprac_pointer_test PRIVATE eagler::thprac)
add_test(NAME eagler-common.thprac-pointer COMMAND eagler_common_thprac_pointer_test)

find_package(Freetype QUIET)
if(Freetype_FOUND)
    add_library(eagler_common_test_imgui STATIC
        ../third_party/imgui/imgui.cpp ../third_party/imgui/imgui_draw.cpp
        ../third_party/imgui/imgui_widgets.cpp ../third_party/imgui/imgui_tables.cpp
        ../third_party/imgui/imgui_freetype.cpp)
    target_include_directories(eagler_common_test_imgui PUBLIC ../third_party/imgui)
    target_compile_definitions(eagler_common_test_imgui PUBLIC IMGUI_DISABLE_WIN32_FUNCTIONS)
    target_link_libraries(eagler_common_test_imgui PUBLIC eagler::thprac Freetype::Freetype)
    add_executable(eagler_common_thprac_keyboard_test thprac-keyboard-test.cpp)
    target_link_libraries(eagler_common_thprac_keyboard_test PRIVATE eagler_common_test_imgui)
    add_test(NAME eagler-common.thprac-keyboard COMMAND eagler_common_thprac_keyboard_test)
    add_executable(eagler_common_thprac_navigation_test thprac-navigation-test.cpp)
    target_link_libraries(eagler_common_thprac_navigation_test PRIVATE eagler_common_test_imgui)
    add_test(NAME eagler-common.thprac-navigation COMMAND eagler_common_thprac_navigation_test)
endif()

add_executable(eagler_common_output_path_test output-path-test.cpp)
target_compile_features(eagler_common_output_path_test PRIVATE cxx_std_17)
target_include_directories(eagler_common_output_path_test PRIVATE ../include)
eagler_link_file_identity(eagler_common_output_path_test)
add_test(NAME eagler-common.output-path COMMAND eagler_common_output_path_test)

add_executable(eagler_common_frame_deadline_test frame-deadline-test.cpp)
target_compile_features(eagler_common_frame_deadline_test PRIVATE cxx_std_17)
target_include_directories(eagler_common_frame_deadline_test PRIVATE ../include)
add_test(NAME eagler-common.frame-deadline COMMAND eagler_common_frame_deadline_test)

add_executable(eagler_common_assertions_enabled_test assertions-enabled-test.cpp)
add_test(NAME eagler-common.assertions-enabled COMMAND eagler_common_assertions_enabled_test)

add_executable(eagler_common_adonis_timing_test adonis-timing-test.cpp)
target_include_directories(eagler_common_adonis_timing_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_adonis_timing_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.adonis-timing COMMAND eagler_common_adonis_timing_test)

add_executable(eagler_common_pc98_prediction_frontier_test pc98-prediction-frontier-test.cpp)
target_include_directories(eagler_common_pc98_prediction_frontier_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_pc98_prediction_frontier_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.pc98-prediction-frontier COMMAND eagler_common_pc98_prediction_frontier_test)

add_executable(eagler_common_spectator_stage_test spectator-stage-test.cpp)
target_include_directories(eagler_common_spectator_stage_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_spectator_stage_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.spectator-stage COMMAND eagler_common_spectator_stage_test)

add_executable(eagler_common_spectator_stage_publisher_boundary_test
    spectator-stage-publisher-boundary-test.cpp
)
target_include_directories(eagler_common_spectator_stage_publisher_boundary_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include"
)
target_link_libraries(eagler_common_spectator_stage_publisher_boundary_test PRIVATE
    eagler::netplay_base
)
add_test(NAME eagler-common.spectator-stage-publisher-boundary
    COMMAND eagler_common_spectator_stage_publisher_boundary_test
)

add_executable(eagler_common_netplay_base_test
    netplay-base-test.cpp
)

target_include_directories(eagler_common_netplay_base_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include"
)

target_link_libraries(eagler_common_netplay_base_test PRIVATE
    eagler::netplay_base
)

add_test(
    NAME eagler-common.netplay-base
    COMMAND eagler_common_netplay_base_test
)

add_executable(eagler_common_netplay_headers_test
    netplay-headers-test.cpp
)

add_executable(eagler_common_input_replay_test input-replay-test.cpp)
target_include_directories(eagler_common_input_replay_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_input_replay_test PRIVATE eagler::input_replay eagler::netplay_base)
add_test(NAME eagler-common.input-replay COMMAND eagler_common_input_replay_test)

add_executable(eagler_common_frame_driver_test frame-driver-test.cpp)
target_include_directories(eagler_common_frame_driver_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_frame_driver_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.frame-driver COMMAND eagler_common_frame_driver_test)

add_executable(eagler_common_simulation_frontier_test simulation-frontier-test.cpp)
target_include_directories(eagler_common_simulation_frontier_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_simulation_frontier_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.simulation-frontier COMMAND eagler_common_simulation_frontier_test)

add_executable(eagler_common_session_channel_test session-channel-test.cpp)
target_include_directories(eagler_common_session_channel_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_session_channel_test PRIVATE eagler::session_channel)
add_test(NAME eagler-common.session-channel COMMAND eagler_common_session_channel_test)

add_executable(eagler_common_calibration_retirement_test calibration-retirement-test.cpp)
target_include_directories(eagler_common_calibration_retirement_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_calibration_retirement_test PRIVATE eagler::session_channel)
add_test(NAME eagler-common.calibration-retirement COMMAND eagler_common_calibration_retirement_test)

add_executable(eagler_common_packet_transaction_test packet-transaction-test.cpp)
target_include_directories(eagler_common_packet_transaction_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_packet_transaction_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.packet-transaction COMMAND eagler_common_packet_transaction_test)

add_executable(eagler_common_confirmation_window_test confirmation-window-test.cpp)
target_include_directories(eagler_common_confirmation_window_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_confirmation_window_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.confirmation-window COMMAND eagler_common_confirmation_window_test)

target_link_libraries(eagler_common_netplay_headers_test PRIVATE
    eagler::netplay_headers
)

add_test(
    NAME eagler-common.netplay-headers
    COMMAND eagler_common_netplay_headers_test
)

add_executable(eagler_common_rollback_journal_test
    rollback-journal-test.cpp
)
target_link_libraries(eagler_common_rollback_journal_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.rollback-journal COMMAND eagler_common_rollback_journal_test)

add_executable(eagler_common_journal_coalesced_restore_test journal-coalesced-restore-test.cpp)
target_link_libraries(eagler_common_journal_coalesced_restore_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.journal-coalesced-restore COMMAND eagler_common_journal_coalesced_restore_test)

add_executable(eagler_common_copy_backend_test netplay-copy-backend-test.cpp)
target_link_libraries(eagler_common_copy_backend_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.copy-backend COMMAND eagler_common_copy_backend_test)

add_executable(eagler_common_confirmed_prefix_test netplay-confirmed-prefix-test.cpp)
target_include_directories(eagler_common_confirmed_prefix_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_confirmed_prefix_test PRIVATE eagler::netplay_base)
add_test(NAME eagler-common.confirmed-prefix COMMAND eagler_common_confirmed_prefix_test)

add_executable(eagler_common_snapshot_policy_test
    snapshot-policy-test.cpp
)
target_link_libraries(eagler_common_snapshot_policy_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.snapshot-policy COMMAND eagler_common_snapshot_policy_test)

add_executable(eagler_common_sparse_pool_test
    sparse-pool-test.cpp
)
target_link_libraries(eagler_common_sparse_pool_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.sparse-pool COMMAND eagler_common_sparse_pool_test)

add_executable(eagler_common_partitioned_pool_test
    partitioned-pool-journal-test.cpp
)
target_link_libraries(eagler_common_partitioned_pool_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.partitioned-pool COMMAND eagler_common_partitioned_pool_test)

add_executable(eagler_common_browser_peer_transport_test
    browser-peer-transport-test.cpp
)
target_link_libraries(eagler_common_browser_peer_transport_test PRIVATE
    eagler::browser_peer_transport
    eagler::websocket_transport
)
add_test(
    NAME eagler-common.browser-peer-transport
    COMMAND eagler_common_browser_peer_transport_test
)

add_executable(eagler_common_netplay_input_test
    netplay-input-test.cpp
)
target_include_directories(eagler_common_netplay_input_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include"
)
target_compile_definitions(eagler_common_netplay_input_test PRIVATE
    TH_ENABLE_MULTIPLAYER_GAMEPLAY
)
target_link_libraries(eagler_common_netplay_input_test PRIVATE
    eagler::netplay_input
)
add_test(
    NAME eagler-common.netplay-input
    COMMAND eagler_common_netplay_input_test
)

add_executable(eagler_common_direct_touch_pipeline_test
    direct-touch-pipeline-test.cpp
)
target_include_directories(eagler_common_direct_touch_pipeline_test PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include"
)
target_link_libraries(eagler_common_direct_touch_pipeline_test PRIVATE
    eagler::netplay_base
    eagler::netplay_input
)
add_test(
    NAME eagler-common.direct-touch-pipeline
    COMMAND eagler_common_direct_touch_pipeline_test
)

add_executable(eagler_common_direct_touch_equivalence_test
    direct-touch-equivalence-test.cpp
)
target_link_libraries(eagler_common_direct_touch_equivalence_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.direct-touch-equivalence
    COMMAND eagler_common_direct_touch_equivalence_test
)

add_executable(eagler_common_frame_advantage_window_test
    frame-advantage-window-test.cpp
)
target_link_libraries(eagler_common_frame_advantage_window_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.frame-advantage-window
    COMMAND eagler_common_frame_advantage_window_test
)

add_executable(eagler_common_frame_budget_test
    frame-budget-test.cpp
)
target_link_libraries(eagler_common_frame_budget_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.frame-budget
    COMMAND eagler_common_frame_budget_test
)

add_executable(eagler_common_frame_pacing_policy_test
    frame-pacing-policy-test.cpp
)

add_executable(eagler_common_session_pacing_test session-pacing-test.cpp)
target_include_directories(eagler_common_session_pacing_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_session_pacing_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.session-pacing COMMAND eagler_common_session_pacing_test)
target_link_libraries(eagler_common_frame_pacing_policy_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.frame-pacing-policy
    COMMAND eagler_common_frame_pacing_policy_test
)

add_executable(eagler_common_confirmed_input_watchdog_test
    confirmed-input-watchdog-test.cpp
)
target_link_libraries(eagler_common_confirmed_input_watchdog_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.confirmed-input-watchdog
    COMMAND eagler_common_confirmed_input_watchdog_test
)

add_executable(eagler_common_rollback_replay_budget_test
    rollback-replay-budget-test.cpp
)
target_link_libraries(eagler_common_rollback_replay_budget_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.rollback-replay-budget
    COMMAND eagler_common_rollback_replay_budget_test
)

add_executable(eagler_common_input_repair_budget_test
    input-repair-budget-test.cpp
)
target_link_libraries(eagler_common_input_repair_budget_test PRIVATE
    eagler::netplay_headers
)
add_test(
    NAME eagler-common.input-repair-budget
    COMMAND eagler_common_input_repair_budget_test
)

add_test(
    NAME eagler-common.input-repair-source-contract
    COMMAND ${CMAKE_COMMAND}
        -DSOURCE=${CMAKE_CURRENT_SOURCE_DIR}/../platform/web/netplay/BrowserPeerTransport.cpp
        -P ${CMAKE_CURRENT_SOURCE_DIR}/browser-peer-repair-source-test.cmake
)

set(EAGLER_COMMON_TEST_GAME "" CACHE STRING "Check generated files for a game, all, or no games (standalone)")
set(EAGLER_COMMON_TEST_VARIANT "both" CACHE STRING "Game modes to check: normal, multiplayer or both")
if(EAGLER_COMMON_TEST_GAME STREQUAL "all")
    find_package(Python3 COMPONENTS Interpreter QUIET)
    if(Python3_Interpreter_FOUND)
        add_test(NAME eagler-common.consumers
            COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/consumer-contract.py")
        execute_process(COMMAND "${Python3_EXECUTABLE}" -B -c "from unicorn import Uc, UC_ARCH_X86"
            RESULT_VARIABLE unicorn_status ERROR_QUIET)
        if(unicorn_status EQUAL 0)
            foreach(name IN ITEMS ghost-rescue ghost-life team-bomb boss-resistance)
                add_test(NAME "eagler-common.pc98.th04-${name}"
                    COMMAND "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/../../tests/gameplay/th04/${name}.py")
            endforeach()
        endif()
        find_program(EAGLER_COMMON_NASM NAMES nasm)
        if(EAGLER_COMMON_NASM)
            file(GLOB guest_tests CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/test_pc98_*.py"
                "${CMAKE_CURRENT_SOURCE_DIR}/../families/pc98/test-practice-*.py")
            foreach(guest_test IN LISTS guest_tests)
                get_filename_component(name "${guest_test}" NAME_WE)
                if(unicorn_status EQUAL 0 OR name STREQUAL "test_pc98_pause_overlays")
                    add_test(NAME "eagler-common.pc98.${name}"
                        COMMAND "${Python3_EXECUTABLE}" -B "${guest_test}")
                    set_tests_properties("eagler-common.pc98.${name}" PROPERTIES
                        ENVIRONMENT "NASM=${EAGLER_COMMON_NASM}")
                endif()
            endforeach()
        endif()
    endif()
endif()

find_program(EAGLER_COMMON_NODE_EXECUTABLE NAMES node node.exe)
# Real peers need a local Relay installation. Only browser seats need Playwright.
# Keep the SDK-only suite runnable in a standalone common/ checkout.
if(EAGLER_COMMON_NODE_EXECUTABLE AND EAGLER_COMMON_NATIVE_ROOM)
    add_executable(eagler_common_native_room_echo EXCLUDE_FROM_ALL native-room-echo.cpp)
    target_link_libraries(eagler_common_native_room_echo PRIVATE eagler::native_peer_transport)
    add_custom_target(eagler_common_udp_room
        COMMAND "${EAGLER_COMMON_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/rtc-room-browser.mjs"
            "$<TARGET_FILE:eagler_common_native_room_echo>" --udp-only
        DEPENDS eagler_common_native_room_echo
        VERBATIM)
endif()
if(TARGET eagler_common_native_room_echo AND TARGET eagler::native_webrtc)
    add_custom_target(eagler_common_rtc_room_browser
        COMMAND "${EAGLER_COMMON_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/rtc-room-browser.mjs"
            "$<TARGET_FILE:eagler_common_native_room_echo>"
        DEPENDS eagler_common_native_room_echo
        VERBATIM)
endif()
if(NOT EAGLER_COMMON_TEST_GAME STREQUAL "")
    if(NOT EAGLER_COMMON_NODE_EXECUTABLE)
        message(FATAL_ERROR "Checking generated game files requires Node.js")
    endif()
    set(game_args)
    if(NOT EAGLER_COMMON_TEST_GAME STREQUAL "all")
        set(game_args "--game=${EAGLER_COMMON_TEST_GAME}" "--variant=${EAGLER_COMMON_TEST_VARIANT}")
    elseif(NOT EAGLER_COMMON_TEST_VARIANT STREQUAL "both")
        message(FATAL_ERROR "Checking all games requires EAGLER_COMMON_TEST_VARIANT=both")
    endif()
    add_test(NAME eagler-common.startup-credits
        COMMAND "${EAGLER_COMMON_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/../tools/sync-startup-developers.mjs" --check ${game_args})
    if(NOT EAGLER_COMMON_TEST_VARIANT STREQUAL "normal")
        add_test(NAME eagler-common.transport-profiles
            COMMAND "${EAGLER_COMMON_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/../tools/transport-profiles.mjs" --check ${game_args})
    endif()
endif()
add_executable(eagler_common_adonis_startup_test adonis-startup-test.cpp ../core/netplay/NetplayProtocol.cpp)
target_include_directories(eagler_common_adonis_startup_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
target_link_libraries(eagler_common_adonis_startup_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.adonis-startup COMMAND eagler_common_adonis_startup_test)
if(EAGLER_COMMON_NODE_EXECUTABLE)
    file(GLOB_RECURSE EAGLER_COMMON_NODE_TESTS CONFIGURE_DEPENDS
        "${CMAKE_CURRENT_SOURCE_DIR}/*.test.mjs"
        "${CMAKE_CURRENT_SOURCE_DIR}/*-test.mjs"
        "${CMAKE_CURRENT_SOURCE_DIR}/*-test.cjs"
        "${CMAKE_CURRENT_SOURCE_DIR}/../browser/*.test.mjs"
        "${CMAKE_CURRENT_SOURCE_DIR}/../families/*.test.mjs"
        "${CMAKE_CURRENT_SOURCE_DIR}/../testkit/*.test.mjs")
    foreach(node_test IN LISTS EAGLER_COMMON_NODE_TESTS)
        if(node_test MATCHES "/fixtures/")
            continue()
        endif()
        file(RELATIVE_PATH node_test_name "${CMAKE_CURRENT_SOURCE_DIR}/.." "${node_test}")
        string(REGEX REPLACE "(\\.test|-test)\\.(mjs|cjs)$" "" node_test_name "${node_test_name}")
        string(REPLACE "/" "." node_test_name "${node_test_name}")
        add_test(NAME "eagler-common.node.${node_test_name}"
            COMMAND ${EAGLER_COMMON_NODE_EXECUTABLE} --test "${node_test}")
    endforeach()
    add_test(NAME eagler-common.adaptive-peer-route-generated
        COMMAND ${EAGLER_COMMON_NODE_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../tools/sync-adaptive-peer-route.mjs --check)
endif()

add_executable(eagler_common_rollback_readonly_batch_test rollback-readonly-batch-test.cpp)
target_link_libraries(eagler_common_rollback_readonly_batch_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.rollback-readonly-batch COMMAND eagler_common_rollback_readonly_batch_test)

add_executable(eagler_common_rollback_capture_window_test rollback-capture-window-test.cpp)
target_link_libraries(eagler_common_rollback_capture_window_test PRIVATE eagler::rollback)
add_test(NAME eagler-common.rollback-capture-window COMMAND eagler_common_rollback_capture_window_test)

add_executable(eagler_common_confirmed_input_clock_test confirmed-input-clock-test.cpp)
target_link_libraries(eagler_common_confirmed_input_clock_test PRIVATE eagler::netplay_base)
target_include_directories(eagler_common_confirmed_input_clock_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fixtures/include")
add_test(NAME eagler-common.confirmed-input-clock COMMAND eagler_common_confirmed_input_clock_test)

add_executable(eagler_common_cooperative_rules_test cooperative-rules-test.cpp)
add_executable(eagler_common_cooperative_menu_input_test cooperative-menu-input-test.cpp)
target_link_libraries(eagler_common_cooperative_menu_input_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.cooperative-menu-input COMMAND eagler_common_cooperative_menu_input_test)
target_link_libraries(eagler_common_cooperative_rules_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.cooperative-rules COMMAND eagler_common_cooperative_rules_test)

add_executable(eagler_common_extrapolation_test ../testkit/extrapolation-check.cpp)
target_link_libraries(eagler_common_extrapolation_test PRIVATE eagler::netplay_headers)
add_test(NAME eagler-common.extrapolation COMMAND eagler_common_extrapolation_test)

if(EAGLER_COMMON_NATIVE_ROOM AND TARGET eagler::native_webrtc)
    find_program(EAGLER_COMMON_TEST_OPENSSL NAMES openssl openssl.exe HINTS "${OPENSSL_ROOT_DIR}/bin")
    if(EAGLER_COMMON_NODE_EXECUTABLE AND EAGLER_COMMON_TEST_OPENSSL)
        if(_eagler_datachannel_links MATCHES "OpenSSL::")
            add_test(NAME eagler-common.native-stage-transport.tls
                COMMAND "${EAGLER_COMMON_NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/native-stage-tls.mjs"
                    "$<TARGET_FILE:eagler_common_native_stage_transport_test>" "${EAGLER_COMMON_TEST_OPENSSL}")
            set_tests_properties(eagler-common.native-stage-transport.tls PROPERTIES TIMEOUT 60)
        endif()
    endif()
    add_executable(eagler_common_swarm_turn_helper desktop-swarm-turn-helper.cpp)
    target_compile_features(eagler_common_swarm_turn_helper PRIVATE cxx_std_17)
    target_link_libraries(eagler_common_swarm_turn_helper PRIVATE nlohmann_json::nlohmann_json)
    add_executable(eagler_common_swarm_turn_test desktop-swarm-turn-test.cpp)
    target_link_libraries(eagler_common_swarm_turn_test PRIVATE
        eagler::native_peer_transport nlohmann_json::nlohmann_json SDL3::SDL3 LibDataChannel::LibDataChannel)
    set_target_properties(eagler_common_swarm_turn_helper eagler_common_swarm_turn_test PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/swarm-turn-test")
    set_target_properties(eagler_common_swarm_turn_helper PROPERTIES OUTPUT_NAME eagler-swarm-turn)
    add_dependencies(eagler_common_swarm_turn_test eagler_common_swarm_turn_helper)
    add_test(NAME eagler-common.swarm-turn COMMAND eagler_common_swarm_turn_test)
    set_tests_properties(eagler-common.swarm-turn PROPERTIES TIMEOUT 15)
endif()
