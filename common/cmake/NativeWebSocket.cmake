include_guard(GLOBAL)

# The upstream global initializer starts ICE, DTLS and SCTP even for a
# WebSocket. Patch only the build-tree copy and link the WS/TLS subset.
function(eagler_add_websocket_sdk source)
    if(TARGET eagler::websocket_sdk)
        return()
    endif()
    if(NOT EXISTS "${source}/src/impl/init.cpp")
        message(FATAL_ERROR "WebSocket-only rooms require the pinned libdatachannel source directory")
    endif()
    find_package(Git REQUIRED)
    find_package(Threads REQUIRED)
    find_package(OpenSSL REQUIRED COMPONENTS Crypto SSL)
    set(work "${CMAKE_CURRENT_BINARY_DIR}/websocket-sdk")
    set(patch "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../third_party/libdatachannel/websocket-only.patch")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${source}/src/impl/init.cpp" "${patch}")
    file(MAKE_DIRECTORY "${work}/patch")
    configure_file("${source}/src/impl/init.cpp" "${work}/patch/init.cpp" @ONLY NEWLINE_STYLE UNIX)
    execute_process(COMMAND "${CMAKE_COMMAND}" -E env "GIT_CEILING_DIRECTORIES=${work}"
        "${GIT_EXECUTABLE}" apply --no-index --unidiff-zero --whitespace=nowarn "${patch}"
        WORKING_DIRECTORY "${work}/patch" COMMAND_ERROR_IS_FATAL ANY)
    configure_file("${work}/patch/init.cpp" "${work}/init.cpp" COPYONLY)
    # TLS certificates use CertificateFingerprint from description.cpp.
    set(sources candidate channel description global message websocket websocketserver
        impl/certificate impl/channel impl/http impl/httpproxytransport impl/logcounter
        impl/pollinterrupter impl/pollservice impl/processor impl/sha impl/tcpserver
        impl/tcptransport impl/threadpool impl/tls impl/tlstransport impl/transport
        impl/utils impl/verifiedtlstransport impl/websocket impl/websocketserver impl/wshandshake impl/wstransport)
    list(TRANSFORM sources PREPEND "${source}/src/")
    list(TRANSFORM sources APPEND ".cpp")
    add_library(eagler_websocket_sdk STATIC ${sources} "${work}/init.cpp")
    set_source_files_properties("${work}/init.cpp" PROPERTIES INCLUDE_DIRECTORIES "${source}/src/impl")
    add_library(eagler::websocket_sdk ALIAS eagler_websocket_sdk)
    target_compile_features(eagler_websocket_sdk PUBLIC cxx_std_17)
    target_compile_definitions(eagler_websocket_sdk PUBLIC RTC_ENABLE_MEDIA=0 RTC_ENABLE_WEBSOCKET=1 RTC_STATIC
        PRIVATE RTC_EXPORTS USE_GNUTLS=0 USE_NICE=0)
    target_include_directories(eagler_websocket_sdk PUBLIC "${source}/include"
        PRIVATE "${source}/include/rtc" "${source}/src" "${source}/src/impl" "${source}/deps/plog/include")
    target_link_libraries(eagler_websocket_sdk PRIVATE OpenSSL::SSL OpenSSL::Crypto Threads::Threads)
    if(WIN32)
        target_compile_definitions(eagler_websocket_sdk PRIVATE WIN32_LEAN_AND_MEAN)
        target_link_libraries(eagler_websocket_sdk PRIVATE ws2_32)
    endif()
endfunction()
