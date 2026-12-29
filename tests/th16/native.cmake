include("${CMAKE_CURRENT_LIST_DIR}/native/CoreTests.cmake")

add_executable(th16-harness EXCLUDE_FROM_ALL "${CMAKE_CURRENT_LIST_DIR}/harness/harness.cpp")
target_link_libraries(th16-harness PRIVATE th16_runtime)
th16_configure(th16-harness)

if(TARGET th16)
    include("${CMAKE_CURRENT_LIST_DIR}/native/AudioDeviceTest.cmake")
    th16_add_audio_device_test(th16)
endif()

if(TARGET th16 AND NOT ANDROID)
    set(TH16_TEST_ARCHIVE "" CACHE FILEPATH "Optional local th16.dat for the native launcher replay test")
    add_executable(th16-launcher-font "${CMAKE_CURRENT_LIST_DIR}/launcher-font.cpp")
    target_include_directories(th16-launcher-font PRIVATE desktop web/cpp ../../common/include)
    target_link_libraries(th16-launcher-font PRIVATE SDL3::SDL3 nlohmann_json::nlohmann_json)
    eagler_configure_native_compiler(th16-launcher-font)
    if(TH16_TEST_ARCHIVE)
        add_executable(th16-launcher-replay "${CMAKE_CURRENT_LIST_DIR}/launcher-replay.cpp")
        target_link_libraries(th16-launcher-replay PRIVATE th16_runtime)
        th16_configure(th16-launcher-replay)
        set(generator "-DGENERATOR=$<TARGET_FILE:th16-launcher-replay>")
    endif()
    add_test(NAME th16-launcher COMMAND ${CMAKE_COMMAND} "-DGAME=$<TARGET_FILE:th16>"
        "-DEMULATOR=${CMAKE_CROSSCOMPILING_EMULATOR}"
        "-DCONTENT=${CMAKE_CURRENT_SOURCE_DIR}/../../common" "-DARCHIVE=${TH16_TEST_ARCHIVE}"
        "-DFONT_READER=$<TARGET_FILE:th16-launcher-font>" ${generator} -P "${CMAKE_CURRENT_LIST_DIR}/launcher.cmake")
endif()
