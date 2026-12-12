cmake_minimum_required(VERSION 3.27)
project(eagler_android LANGUAGES C CXX)

if(NOT ANDROID)
    message(FATAL_ERROR "Use the Android NDK toolchain")
endif()
set(EAGLER_ANDROID_PORT th10 CACHE STRING "Native games to package")
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_JOB_POOLS "compile=2;link=1")
set(CMAKE_JOB_POOL_COMPILE compile)
set(CMAKE_JOB_POOL_LINK link)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)

include(FetchContent)
# SDL_ttf's pinned submodules contain paths beyond the legacy Windows limit.
# This affects only child Git commands during this configure process.
if(CMAKE_HOST_WIN32)
    set(git_config_count "$ENV{GIT_CONFIG_COUNT}")
    if(NOT git_config_count)
        set(git_config_count 0)
    endif()
    set(ENV{GIT_CONFIG_KEY_${git_config_count}} core.longpaths)
    set(ENV{GIT_CONFIG_VALUE_${git_config_count}} true)
    math(EXPR git_config_count "${git_config_count} + 1")
    set(ENV{GIT_CONFIG_COUNT} "${git_config_count}")
endif()
set(FETCHCONTENT_UPDATES_DISCONNECTED ON)
set(SDL_SHARED ON CACHE BOOL "" FORCE)
set(SDL_STATIC OFF CACHE BOOL "" FORCE)
set(SDL_TEST_LIBRARY OFF CACHE BOOL "" FORCE)
set(SDL_TESTS OFF CACHE BOOL "" FORCE)
set(SDL_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SDL_DISABLE_INSTALL ON CACHE BOOL "" FORCE)
FetchContent_Declare(SDL
    URL https://github.com/libsdl-org/SDL/releases/download/release-3.4.12/SDL3-3.4.12.tar.gz
    URL_HASH SHA256=f07b958a9ac5020fb7a44cadb957f658b2149c3c8abb4f63145fac9303249db7
    BINARY_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL"
    SUBBUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL-populate")
FetchContent_MakeAvailable(SDL)

set(BUILD_SHARED_LIBS OFF)
set(SDLTTF_VENDORED ON CACHE BOOL "" FORCE)
set(SDLTTF_PLUTOSVG OFF CACHE BOOL "" FORCE)
set(SDLTTF_SAMPLES OFF CACHE BOOL "" FORCE)
set(SDLTTF_INSTALL OFF CACHE BOOL "" FORCE)
FetchContent_Declare(SDL_ttf
    GIT_REPOSITORY https://github.com/libsdl-org/SDL_ttf.git
    GIT_TAG a1ce3670aec736ecbf0936c43f2f0cc53aa61e5b
    GIT_SUBMODULES external/freetype external/harfbuzz
    BINARY_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_ttf"
    SUBBUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_ttf-populate")
FetchContent_MakeAvailable(SDL_ttf)

set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
FetchContent_Declare(json
    URL https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz
    URL_HASH SHA256=42f6e95cad6ec532fd372391373363b62a14af6d771056dbfc86160e6dfff7aa)
FetchContent_MakeAvailable(json)

include("../cmake/NativeGles.cmake")
set(common_imgui "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/imgui")
add_library(eagler_android_imgui SHARED
    "${common_imgui}/imgui.cpp" "${common_imgui}/imgui_draw.cpp"
    "${common_imgui}/imgui_widgets.cpp" "${common_imgui}/imgui_tables.cpp"
    "${common_imgui}/imgui_freetype.cpp" "${common_imgui}/backends/imgui_impl_opengl3.cpp")
target_include_directories(eagler_android_imgui PUBLIC "${common_imgui}" "${common_imgui}/backends")
target_compile_definitions(eagler_android_imgui PRIVATE IMGUI_IMPL_OPENGL_ES3 IMGUI_DISABLE_WIN32_FUNCTIONS)
target_link_libraries(eagler_android_imgui PRIVATE Freetype::Freetype)
eagler_link_native_gles(eagler_android_imgui EAGLER_ANDROID_IMGUI_GLES)
add_library(eagler_android_touch SHARED "../src/input/NativeTouch.cpp" "../src/input/TouchPanels.cpp" TouchHost.cpp)
target_compile_features(eagler_android_touch PRIVATE cxx_std_17)
target_include_directories(eagler_android_touch PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}" "../include")
target_compile_definitions(eagler_android_touch INTERFACE EAGLER_NATIVE_TOUCH=1)
target_link_libraries(eagler_android_touch PRIVATE SDL3::SDL3 eagler_android_imgui nlohmann_json::nlohmann_json)

if(EAGLER_ANDROID_TH09_ROOM_MANIFEST OR "th10mp" IN_LIST EAGLER_ANDROID_PORT)
    if(NOT EAGLER_ANDROID_ROOM_DEPS)
        set(EAGLER_ANDROID_ROOM_DEPS "${EAGLER_ANDROID_TH09_ROOM_DEPS}")
    endif()
    if(NOT EAGLER_ANDROID_ROOM_DEPS)
        message(FATAL_ERROR "Android multiplayer requires the shared native room dependencies")
    endif()
    include("../cmake/NativeRoomDependencies.cmake")
    set(android_room_sdk "${EAGLER_ANDROID_ROOM_DEPS}/${ANDROID_ABI}")
    set(OPENSSL_ROOT_DIR "${android_room_sdk}/openssl")
    set(OPENSSL_INCLUDE_DIR "${OPENSSL_ROOT_DIR}/include" CACHE PATH "Android OpenSSL headers" FORCE)
    set(OPENSSL_CRYPTO_LIBRARY "${OPENSSL_ROOT_DIR}/lib/libcrypto.a" CACHE FILEPATH "Android libcrypto" FORCE)
    set(OPENSSL_SSL_LIBRARY "${OPENSSL_ROOT_DIR}/lib/libssl.a" CACHE FILEPATH "Android libssl" FORCE)
    set(CURL_DIR "${android_room_sdk}/curl/lib/cmake/CURL")
    find_package(OpenSSL REQUIRED COMPONENTS Crypto SSL)
    eagler_add_native_room_dependencies("${CMAKE_CURRENT_SOURCE_DIR}/.." "${EAGLER_ANDROID_ROOM_DEPS}/libdatachannel")
    add_library(eagler_android_room_host SHARED ../src/netplay/RoomHost.cpp)
    target_include_directories(eagler_android_room_host PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
    # Both games call this layer directly. Include the complete public APIs and
    # link their transitive ENet, TLS, curl and WebSocket libraries once.
    set(android_room_components
        eagler_common_native_runtime eagler_common_native_room_services
        eagler_common_native_peer_transport eagler_common_native_http)
    string(JOIN "," whole_room_components WHOLE_ARCHIVE ${android_room_components})
    set_property(TARGET eagler_android_room_host PROPERTY LINK_LIBRARY_OVERRIDE "${whole_room_components}")
    target_link_libraries(eagler_android_room_host
        PUBLIC eagler::netplay_headers nlohmann_json::nlohmann_json
        PRIVATE SDL3::SDL3 ${android_room_components})
    include("../cmake/RoomChat.cmake")
    add_library(eagler_android_room_chat SHARED
        "../src/overlay/RoomHud.cpp" "../src/overlay/SdlImGuiOverlay.cpp")
    eagler_add_room_chat(eagler_android_room_chat)
    target_compile_definitions(eagler_android_room_chat PRIVATE IMGUI_IMPL_OPENGL_ES3)
    target_link_libraries(eagler_android_room_chat PUBLIC eagler_android_room_host PRIVATE SDL3::SDL3 eagler_android_imgui)
    eagler_link_native_gles(eagler_android_room_chat EAGLER_CHAT_GLES)
endif()

if(EAGLER_ANDROID_ASSET_DIR)
    if(NOT EAGLER_ANDROID_TH09_ROOM_MANIFEST)
        file(REMOVE "${EAGLER_ANDROID_ASSET_DIR}/th09-room-runtime.json")
    endif()
    if(EAGLER_ANDROID_TH10MP_ROOM_MANIFEST AND "th10mp" IN_LIST EAGLER_ANDROID_PORT)
        configure_file("${EAGLER_ANDROID_TH10MP_ROOM_MANIFEST}"
            "${EAGLER_ANDROID_ASSET_DIR}/th10mp-room-runtime.json" COPYONLY)
    else()
        file(REMOVE "${EAGLER_ANDROID_ASSET_DIR}/th10mp-room-runtime.json")
    endif()
    configure_file("${json_SOURCE_DIR}/LICENSE.MIT" "${EAGLER_ANDROID_ASSET_DIR}/licenses/json.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../third_party/imgui/LICENSE.txt" "${EAGLER_ANDROID_ASSET_DIR}/licenses/ImGui.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../third_party/lucide/LICENSE" "${EAGLER_ANDROID_ASSET_DIR}/licenses/Lucide.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../../ports/th10/web/cpp/rebuild/third_party/fast_float.LICENSE" "${EAGLER_ANDROID_ASSET_DIR}/licenses/fast_float.txt" COPYONLY)
    configure_file("${sdl_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3_ttf.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/freetype/docs/FTL.TXT"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/FreeType.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/harfbuzz/COPYING"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/HarfBuzz.txt" COPYONLY)
endif()

foreach(port IN LISTS EAGLER_ANDROID_PORT)
    if(NOT port MATCHES "^(th08|th09|th10|th10mp)$")
        message(FATAL_ERROR "Unsupported Android runtime: ${port}")
    endif()
    if(port STREQUAL "th08")
        add_subdirectory("../../ports/th08" game-th08)
        target_link_libraries(th08 PRIVATE eagler_android_touch)
    elseif(port STREQUAL "th10")
        add_subdirectory("../../ports/th10" game)
        target_link_libraries(th10 PRIVATE eagler_android_touch)
    elseif(port STREQUAL "th09")
        if(EAGLER_ANDROID_TH09_ROOM_MANIFEST)
            set(TH09_LIBDATACHANNEL_SOURCE "${EAGLER_ANDROID_ROOM_DEPS}/libdatachannel")
        endif()
        add_subdirectory("../../ports/th09" game-th09)
        target_link_libraries(th09 PRIVATE eagler_android_touch)
        if(EAGLER_ANDROID_TH09_ROOM_MANIFEST)
            target_link_libraries(th09 PRIVATE eagler_android_room_chat)
        endif()
    else()
        add_subdirectory("../../ports/th10-mp" game-th10mp)
        target_link_libraries(th10-mp PRIVATE eagler_android_room_chat eagler_android_touch)
    endif()
endforeach()
