add_executable(th12_stage2_camera "${CMAKE_CURRENT_LIST_DIR}/stage2-camera.cpp")
target_compile_features(th12_stage2_camera PRIVATE cxx_std_20)
target_include_directories(th12_stage2_camera PRIVATE src)
add_test(NAME th12_stage2_camera COMMAND th12_stage2_camera
  "${CMAKE_CURRENT_LIST_DIR}/fixtures/stage2-camera-original.json")

add_executable(th12_enemy_movement_animation "${CMAKE_CURRENT_LIST_DIR}/enemy-movement-animation.cpp")
target_link_libraries(th12_enemy_movement_animation PRIVATE th12_runtime)
add_test(NAME th12_enemy_movement_animation COMMAND th12_enemy_movement_animation
  "${CMAKE_CURRENT_LIST_DIR}/fixtures/enemy-movement-animation-original.json")

add_executable(th12_hostile_pool_storage "${CMAKE_CURRENT_LIST_DIR}/hostile-pool-storage.cpp")
target_link_libraries(th12_hostile_pool_storage PRIVATE th12_runtime)
add_test(NAME th12_hostile_pool_storage COMMAND th12_hostile_pool_storage)

if(TH12_ENABLE_THPRAC)
  add_executable(th12_practice_ui_smoke "${CMAKE_CURRENT_LIST_DIR}/practice-ui-smoke.cpp")
  target_link_libraries(th12_practice_ui_smoke PRIVATE th12_runtime)
  add_test(NAME th12_practice_ui_smoke COMMAND th12_practice_ui_smoke)
endif()

if(TH12_MULTIPLAYER)
  add_executable(th12_native_smoke "${CMAKE_CURRENT_LIST_DIR}/multiplayer-smoke.cpp")
  target_link_libraries(th12_native_smoke PRIVATE th12_runtime)
  add_test(NAME th12_native_smoke COMMAND th12_native_smoke)

  add_executable(th12_cooperative_life "${CMAKE_CURRENT_LIST_DIR}/cooperative-life.cpp")
  target_link_libraries(th12_cooperative_life PRIVATE th12_runtime)
  add_test(NAME th12_cooperative_life COMMAND th12_cooperative_life)

  add_executable(th12_multiplayer_assets "${CMAKE_CURRENT_LIST_DIR}/multiplayer-assets.cpp")
  target_link_libraries(th12_multiplayer_assets PRIVATE th12_runtime)
  set(TH12_TEST_DATA "" CACHE FILEPATH "Local th12.data for multiplayer rollback and stage transitions")
  if(TH12_TEST_DATA)
    find_program(TH12_TEST_NODE NAMES node REQUIRED)
    add_test(NAME th12_multiplayer_assets COMMAND "${TH12_TEST_NODE}"
      "${CMAKE_CURRENT_LIST_DIR}/multiplayer-data.mjs" "${TH12_TEST_DATA}"
      ${CMAKE_CROSSCOMPILING_EMULATOR} "$<TARGET_FILE:th12_multiplayer_assets>")
  elseif(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../th12/site/assets/default.ecl")
    add_test(NAME th12_multiplayer_assets COMMAND th12_multiplayer_assets "${CMAKE_CURRENT_SOURCE_DIR}/../th12/site/assets")
  endif()
endif()
