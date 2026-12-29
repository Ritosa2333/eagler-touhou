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
