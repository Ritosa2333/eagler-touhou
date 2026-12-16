include(FetchContent)
set(BUILD_SHARED_LIBS OFF)
set(FT_DISABLE_ZLIB ON CACHE BOOL "" FORCE)
set(FT_DISABLE_BZIP2 ON CACHE BOOL "" FORCE)
set(FT_DISABLE_PNG ON CACHE BOOL "" FORCE)
set(FT_DISABLE_BROTLI ON CACHE BOOL "" FORCE)
set(FT_DISABLE_HARFBUZZ ON CACHE BOOL "" FORCE)
FetchContent_Declare(th09_freetype
    URL https://codeload.github.com/freetype/freetype/tar.gz/refs/tags/VER-2-14-3
    URL_HASH SHA256=dc49de6b01a266eef4876a4dd34d9842c475d3e28ff2eff63bd2fb760ab56261)
FetchContent_MakeAvailable(th09_freetype)
if(NOT TARGET Freetype::Freetype)
    add_library(Freetype::Freetype ALIAS freetype)
endif()
find_program(TH09_NODE_EXECUTABLE NAMES node node.exe REQUIRED)
set(quick_chat_contract "${EAGLER_COMMON_ROOT}/contracts/multiplayer-quick-chat.mjs")
set(quick_chat_header "${CMAKE_CURRENT_BINARY_DIR}/Th09QuickChat.hpp")
add_custom_command(OUTPUT "${quick_chat_header}"
    COMMAND "${TH09_NODE_EXECUTABLE}" "${EAGLER_COMMON_ROOT}/tools/generate-native-quick-chat.mjs"
        "${quick_chat_contract}" "${quick_chat_header}" "th09::desktop"
    DEPENDS "${quick_chat_contract}" "${EAGLER_COMMON_ROOT}/tools/generate-native-quick-chat.mjs" VERBATIM)
target_sources(th09 PRIVATE desktop/DesktopOverlay.cpp "${quick_chat_header}")
set(account_imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
target_sources(th09 PRIVATE
    "${EAGLER_COMMON_ROOT}/src/overlay/AccountPanel.cpp"
    "${EAGLER_COMMON_ROOT}/src/overlay/RoomHud.cpp"
    "${EAGLER_COMMON_ROOT}/src/overlay/SdlImGuiOverlay.cpp"
    "${EAGLER_COMMON_ROOT}/src/input/NativeTouch.cpp"
    "${EAGLER_COMMON_ROOT}/src/input/TouchPanels.cpp"
    "${account_imgui}/imgui.cpp" "${account_imgui}/imgui_draw.cpp" "${account_imgui}/imgui_widgets.cpp"
    "${account_imgui}/imgui_tables.cpp" "${account_imgui}/imgui_freetype.cpp"
    "${account_imgui}/backends/imgui_impl_opengl3.cpp")
target_include_directories(th09 PRIVATE "${account_imgui}" "${account_imgui}/backends")
target_compile_definitions(th09 PRIVATE EAGLER_NATIVE_TOUCH=1 IMGUI_DISABLE_WIN32_FUNCTIONS IMGUI_IMPL_OPENGL_ES3)
target_include_directories(th09 PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
target_link_libraries(th09 PRIVATE Freetype::Freetype)
target_compile_definitions(th09 PRIVATE TH09_NATIVE_OVERLAY=1)
if(WIN32)
    target_compile_definitions(th09 PRIVATE _WIN32_WINNT=0x0A00)
endif()
target_sources(th09 PRIVATE "${EAGLER_COMMON_ROOT}/platform/native/netplay/RoomHost.cpp")
include("${EAGLER_COMMON_ROOT}/cmake/RoomChat.cmake")
eagler_add_room_chat(th09)
set_property(TARGET th09 APPEND PROPERTY EAGLER_NATIVE_RUNTIME_FILES
    "${EAGLER_COMMON_ROOT}/fonts/blend.bin" "${EAGLER_COMMON_ROOT}/fonts/codepages.bin"
    "${EAGLER_COMMON_ROOT}/fonts/msgothic.ttc" "${EAGLER_COMMON_ROOT}/fonts/Umefont.LICENSE.html")
option(TH09_NATIVE_ROOM_TEST "Enable unattended native room validation" OFF)
if(TH09_NATIVE_ROOM_TEST)
    target_compile_definitions(th09 PRIVATE TH09_NATIVE_ROOM_TEST=1)
endif()
add_custom_command(TARGET th09 POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${account_imgui}/LICENSE.txt" "$<TARGET_FILE_DIR:th09>/LICENSE-ImGui.txt"
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${EAGLER_COMMON_ROOT}/fonts/unifont.otf" "$<TARGET_FILE_DIR:th09>/unifont.otf"
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${EAGLER_COMMON_ROOT}/fonts/OFL-Unifont.txt" "$<TARGET_FILE_DIR:th09>/OFL-Unifont.txt"
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${th09_freetype_SOURCE_DIR}/docs/FTL.TXT" "$<TARGET_FILE_DIR:th09>/LICENSE-FreeType.txt"
    VERBATIM)
set_property(TARGET th09 APPEND PROPERTY EAGLER_NATIVE_RUNTIME_FILES
    "$<TARGET_FILE_DIR:th09>/LICENSE-ImGui.txt"
    "$<TARGET_FILE_DIR:th09>/unifont.otf"
    "$<TARGET_FILE_DIR:th09>/OFL-Unifont.txt"
    "$<TARGET_FILE_DIR:th09>/LICENSE-FreeType.txt")
