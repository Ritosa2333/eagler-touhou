# th16 原生参考用例：只链接 th16_runtime，不依赖 Node 与真实资源。
# 黄金取自 tests/th16/golden（与 node --test 共用同一份原版参考值）。
add_library(th16_test_support STATIC "${CMAKE_CURRENT_LIST_DIR}/Test.cpp")
target_include_directories(th16_test_support PUBLIC "${CMAKE_CURRENT_LIST_DIR}" web/cpp)
target_compile_definitions(th16_test_support PUBLIC TH16_GOLDEN_DIR="${CMAKE_CURRENT_LIST_DIR}/../golden")
th16_configure(th16_test_support)

function(th16_add_core_test name source)
    add_executable(${name} "${CMAKE_CURRENT_LIST_DIR}/${source}")
    target_link_libraries(${name} PRIVATE th16_test_support th16_runtime)
    th16_configure(${name})
    add_test(NAME ${name} COMMAND ${name})
endfunction()

th16_add_core_test(th16-rng rng-reference.cpp)
th16_add_core_test(th16-replay replay-reference.cpp)
th16_add_core_test(th16-score score-reference.cpp)
th16_add_core_test(th16-sound sound-reference.cpp)
