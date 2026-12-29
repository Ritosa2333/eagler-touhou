cmake_minimum_required(VERSION 3.20)
project(th128 LANGUAGES CXX)

include(portable/NativeCore.cmake)
th128_add_core(th128_runtime "${CMAKE_CURRENT_SOURCE_DIR}")
th128_test_core(th128_runtime)
