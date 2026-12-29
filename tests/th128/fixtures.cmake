set(TH128_RAW_DIR "" CACHE PATH "Prepared TH128 raw directory containing front.anm and pl00.anm")
set(TH128_REPLAY_STAGE_HEADER "" CACHE FILEPATH "144-byte original stage 2 rank 3 replay header with 2529 grazes")

function(th128_fixture name domain source)
    set(test "th128_${name}")
    set(tests "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/..")
    add_executable(${test} "${tests}/${domain}/th128/${source}.cpp")
    target_include_directories(${test} PRIVATE "${tests}/gameplay/th128")
    target_link_libraries(${test} PRIVATE ${target})
    add_test(NAME ${test} COMMAND ${test} ${ARGN})
endfunction()

th128_fixture(ecl428 gameplay ecl428/fixture)
th128_fixture(spell_live_mode gameplay spell-live-mode/fixture)
th128_fixture(spell_stage_bonus gameplay spell-stage-bonus/fixture)
th128_fixture(spell_compatibility gameplay spell-stage-bonus/compatibility)
th128_fixture(spell_flags gameplay spell-stage-bonus/flags)
th128_fixture(perfect_held_gate gameplay perfect-held-gate/fixture)
th128_fixture(replay_graze_writer replay replay-graze/fixture)

if(TH128_RAW_DIR)
    th128_fixture(continued_carry gameplay continued-carry/fixture "${TH128_RAW_DIR}/front.anm")
    th128_fixture(held_window_sound audio held-window-sound/fixture "${TH128_RAW_DIR}/pl00.anm")
    th128_fixture(perfect_activation_sound audio perfect-activation-sound/fixture
                  "${TH128_RAW_DIR}/front.anm" "${TH128_RAW_DIR}/pl00.anm")
    th128_fixture(spell_hud render spell-hud/fixture
                  "${TH128_RAW_DIR}/bullet.anm" "${TH128_RAW_DIR}/boss01.anm" "${TH128_RAW_DIR}/text.anm"
                  "${TH128_RAW_DIR}/ascii.anm" "${TH128_RAW_DIR}/card.anm" "${TH128_RAW_DIR}/pl00.anm")
    if(TH128_REPLAY_STAGE_HEADER)
        add_test(NAME th128_replay_graze_restore COMMAND th128_replay_graze_writer
                 "${TH128_RAW_DIR}/front.anm" "${TH128_REPLAY_STAGE_HEADER}")
    endif()
elseif(TH128_REPLAY_STAGE_HEADER)
    message(FATAL_ERROR "TH128_REPLAY_STAGE_HEADER also requires TH128_RAW_DIR")
endif()
