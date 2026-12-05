# th16 原生音频设备用例：真实资源下的离线混音对照与设备回调供数。
# TH16_TEST_CONTENT 指向含 th16.dat、thbgm.dat 与 music/（OGG）的内容目录；未设置时不登记。
set(TH16_TEST_CONTENT "" CACHE PATH "Real th16 content directory (th16.dat, thbgm.dat, music/) for the audio device test")
set(TH16_AUDIO_DEVICE_TEST_DIR "${CMAKE_CURRENT_LIST_DIR}")   # 函数体内的 CMAKE_CURRENT_LIST_DIR 指向调用方目录
function(th16_add_audio_device_test game)
    if(NOT BUILD_TESTING OR NOT TH16_TEST_CONTENT)
        return()
    endif()
    set(test_target "${game}-audio-device-test")
    if(NOT EXISTS "${TH16_TEST_CONTENT}/th16.dat" OR NOT EXISTS "${TH16_TEST_CONTENT}/thbgm.dat" OR
       NOT IS_DIRECTORY "${TH16_TEST_CONTENT}/music")
        message(FATAL_ERROR "TH16_TEST_CONTENT needs th16.dat, thbgm.dat and music/")
    endif()
    add_executable(${test_target} "${TH16_AUDIO_DEVICE_TEST_DIR}/audio-device-test.cpp" web/cpp/sdl/AudioDevice.cpp)
    target_include_directories(${test_target} PRIVATE web/cpp ../../common/include "${TH16_AUDIO_DEVICE_TEST_DIR}")
    target_compile_definitions(${test_target} PRIVATE TH16_HAS_SDL=1)
    target_link_libraries(${test_target} PRIVATE th16_runtime SDL3::SDL3)
    th16_configure(${test_target})
    add_test(NAME ${test_target} COMMAND ${test_target}
        "${TH16_TEST_CONTENT}/th16.dat" "${TH16_TEST_CONTENT}" "${CMAKE_CURRENT_BINARY_DIR}/audio-device-pcm.csv")
    set_tests_properties(${test_target} PROPERTIES TIMEOUT 120 ENVIRONMENT "SDL_AUDIODRIVER=dummy")
    if(WIN32)
        set_property(TEST ${test_target} APPEND PROPERTY ENVIRONMENT_MODIFICATION
            "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3>")
    endif()
endfunction()
