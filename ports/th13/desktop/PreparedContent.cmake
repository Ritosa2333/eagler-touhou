# TH13 and TH13-mp read the same prepared archive. Keep the C++20 digest
# dependency local to the native content reader.
if(NOT TARGET th13_prepared)
    include("${CMAKE_CURRENT_LIST_DIR}/../../../common/cmake/NativeJson.cmake")
    add_library(th13_prepared STATIC "${CMAKE_CURRENT_LIST_DIR}/PreparedContent.cpp")
    eagler_configure_native_compiler(th13_prepared)
    target_compile_features(th13_prepared PRIVATE cxx_std_20)
    target_compile_definitions(th13_prepared PUBLIC TH13_PREPARED_CONTENT=1)
    target_include_directories(th13_prepared PUBLIC "${CMAKE_CURRENT_LIST_DIR}"
        PRIVATE "${CMAKE_CURRENT_LIST_DIR}/../../../common/include")
    target_link_libraries(th13_prepared PRIVATE nlohmann_json::nlohmann_json SDL3::SDL3)
endif()
