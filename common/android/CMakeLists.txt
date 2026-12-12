cmake_minimum_required(VERSION 3.27)
project(eagler_android LANGUAGES C CXX)

if(NOT ANDROID)
    message(FATAL_ERROR "Use the Android NDK toolchain")
endif()
set(runtime_catalog "${CMAKE_CURRENT_SOURCE_DIR}/assets/android-runtimes.json")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${runtime_catalog}")
file(READ "${runtime_catalog}" catalog)
string(JSON default_runtime GET "${catalog}" defaultRuntime)
set(EAGLER_ANDROID_PORT "${default_runtime}" CACHE STRING "Native games to package")
string(JSON runtime_count LENGTH "${catalog}" runtimes)
math(EXPR last_runtime "${runtime_count} - 1")
set(android_room_enabled OFF)
foreach(index RANGE "${last_runtime}")
    string(JSON runtime MEMBER "${catalog}" runtimes "${index}")
    string(JSON room_policy GET "${catalog}" runtimes "${runtime}" room)
    list(APPEND registered_runtimes "${runtime}")
    if(room_policy STREQUAL "none")
        continue()
    endif()
    string(TOUPPER "${runtime}" runtime_upper)
    set(room_manifest "${EAGLER_ANDROID_${runtime_upper}_ROOM_MANIFEST}")
    if(room_manifest)
        if(NOT runtime IN_LIST EAGLER_ANDROID_PORT)
            message(FATAL_ERROR "${runtime} room identity requires its runtime")
        endif()
        set(android_room_enabled ON)
        set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${room_manifest}")
        if(EAGLER_ANDROID_ASSET_DIR)
            configure_file("${room_manifest}" "${EAGLER_ANDROID_ASSET_DIR}/${runtime}-room-runtime.json" COPYONLY)
        endif()
    elseif(room_policy STREQUAL "required" AND runtime IN_LIST EAGLER_ANDROID_PORT)
        message(FATAL_ERROR "${runtime} requires its room identity")
    elseif(EAGLER_ANDROID_ASSET_DIR)
        file(REMOVE "${EAGLER_ANDROID_ASSET_DIR}/${runtime}-room-runtime.json")
    endif()
endforeach()
foreach(runtime IN LISTS EAGLER_ANDROID_PORT)
    if(NOT runtime IN_LIST registered_runtimes)
        message(FATAL_ERROR "Unsupported Android runtime: ${runtime}")
    endif()
endforeach()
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

# The pinned SDL_ttf keeps its vendored FreeType and HarfBuzz static inside
# one Android library. The game runtimes and ImGui link to that same library.
set(BUILD_SHARED_LIBS ON)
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
set(BUILD_SHARED_LIBS OFF)

# The pinned vendor deliberately hides FreeType even in a shared ttf build.
# Publish its C API for the bundled ImGui consumer, keeping HarfBuzz private.
get_target_property(freetype_definitions freetype COMPILE_DEFINITIONS)
list(REMOVE_ITEM freetype_definitions "FT_PUBLIC_FUNCTION_ATTRIBUTE=")
set_property(TARGET freetype PROPERTY COMPILE_DEFINITIONS "${freetype_definitions}")
set(ttf_export_list "${sdl_ttf_SOURCE_DIR}/src/SDL_ttf.sym")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${ttf_export_list}")
file(READ "${ttf_export_list}" ttf_exports)
string(REPLACE "global:" "global:\n    FT_*;" android_font_exports "${ttf_exports}")
if(android_font_exports STREQUAL ttf_exports)
    message(FATAL_ERROR "The SDL_ttf export list no longer has the expected format")
endif()
set(android_font_export_list "${CMAKE_CURRENT_BINARY_DIR}/android-fonts.sym")
file(CONFIGURE OUTPUT "${android_font_export_list}" CONTENT "@android_font_exports@" @ONLY)
get_target_property(ttf_link_options SDL3_ttf-shared LINK_OPTIONS)
list(REMOVE_ITEM ttf_link_options "-Wl,--version-script=${ttf_export_list}")
set_property(TARGET SDL3_ttf-shared PROPERTY LINK_OPTIONS "${ttf_link_options}")
set_property(TARGET SDL3_ttf-shared APPEND PROPERTY LINK_DEPENDS "${android_font_export_list}")
target_link_options(SDL3_ttf-shared PRIVATE
    "LINKER:--version-script=${android_font_export_list}"
    # Keep the synthetic bold and oblique entry points used by ImGui.
    "LINKER:--undefined=FT_GlyphSlot_Embolden"
    "LINKER:--undefined=FT_GlyphSlot_Oblique")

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
target_include_directories(eagler_android_imgui PRIVATE
    "$<TARGET_PROPERTY:Freetype::Freetype,INTERFACE_INCLUDE_DIRECTORIES>")
target_link_libraries(eagler_android_imgui PRIVATE SDL3_ttf::SDL3_ttf)
eagler_link_native_gles(eagler_android_imgui EAGLER_ANDROID_IMGUI_GLES)
add_library(eagler_android_touch SHARED "../src/input/NativeTouch.cpp" "../src/input/TouchPanels.cpp" TouchHost.cpp)
target_compile_features(eagler_android_touch PRIVATE cxx_std_17)
target_include_directories(eagler_android_touch PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}" "../include")
target_compile_definitions(eagler_android_touch INTERFACE EAGLER_NATIVE_TOUCH=1)
target_link_libraries(eagler_android_touch PRIVATE SDL3::SDL3 eagler_android_imgui nlohmann_json::nlohmann_json)

if(android_room_enabled)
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
    add_library(eagler_android_room_host SHARED ../platform/native/netplay/RoomHost.cpp)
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
    configure_file("${json_SOURCE_DIR}/LICENSE.MIT" "${EAGLER_ANDROID_ASSET_DIR}/licenses/json.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../third_party/imgui/LICENSE.txt" "${EAGLER_ANDROID_ASSET_DIR}/licenses/ImGui.txt" COPYONLY)
    configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../third_party/lucide/LICENSE" "${EAGLER_ANDROID_ASSET_DIR}/licenses/Lucide.txt" COPYONLY)
    configure_file("${sdl_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/LICENSE.txt"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/SDL3_ttf.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/freetype/docs/FTL.TXT"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/FreeType.txt" COPYONLY)
    configure_file("${sdl_ttf_SOURCE_DIR}/external/harfbuzz/COPYING"
        "${EAGLER_ANDROID_ASSET_DIR}/licenses/HarfBuzz.txt" COPYONLY)
endif()

function(eagler_add_android_runtime runtime)
    string(JSON target GET "${catalog}" runtimes "${runtime}" target)
    string(TOUPPER "${runtime}" runtime_upper)
    set(EAGLER_ANDROID_ROOM_MANIFEST "${EAGLER_ANDROID_${runtime_upper}_ROOM_MANIFEST}")
    add_subdirectory("../../ports/${target}" "game-${runtime}")
    if(EAGLER_ANDROID_ASSET_DIR)
        get_property(licenses TARGET "${target}" PROPERTY EAGLER_ANDROID_LICENSES)
        foreach(license IN LISTS licenses)
            get_filename_component(name "${license}" NAME_WLE)
            file(SHA256 "${license}" hash)
            get_property(previous GLOBAL PROPERTY "EAGLER_LICENSE_${name}")
            if(previous AND NOT previous STREQUAL hash)
                message(FATAL_ERROR "Conflicting Android licenses for ${name}")
            endif()
            set_property(GLOBAL PROPERTY "EAGLER_LICENSE_${name}" "${hash}")
            configure_file("${license}" "${EAGLER_ANDROID_ASSET_DIR}/licenses/${name}.txt" COPYONLY)
        endforeach()
    endif()
    target_link_libraries("${target}" PRIVATE eagler_android_touch)
    if(EAGLER_ANDROID_ROOM_MANIFEST)
        target_link_libraries("${target}" PRIVATE eagler_android_room_chat)
    endif()
endfunction()

foreach(runtime IN LISTS EAGLER_ANDROID_PORT)
    eagler_add_android_runtime("${runtime}")
endforeach()
