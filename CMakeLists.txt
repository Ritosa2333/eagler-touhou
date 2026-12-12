cmake_minimum_required(VERSION 3.27)
project(th11_desktop LANGUAGES CXX)

if(EMSCRIPTEN)
    message(FATAL_ERROR "Use portable/build.mjs for the Web runtime.")
endif()

if(NOT ANDROID)
    find_package(SDL3 3.2 CONFIG REQUIRED)
    find_package(SDL3_ttf CONFIG REQUIRED)
    find_package(Freetype REQUIRED)
endif()
include("../../common/cmake/NativeGles.cmake")
include("../../common/cmake/NativeRuntime.cmake")

set(EAGLER_COMMON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../common" CACHE PATH "Shared Eagler source directory")
set(imgui "${EAGLER_COMMON_ROOT}/third_party/imgui")
file(GLOB runtime_sources CONFIGURE_DEPENDS web/cpp/game/*.cpp web/cpp/sdl/*.cpp)
if(ANDROID)
    add_library(th11 SHARED)
    target_link_libraries(th11 PRIVATE eagler_android_imgui)
else()
    add_executable(th11)
    target_sources(th11 PRIVATE
        "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp" "${imgui}/imgui_freetype.cpp"
        "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
    target_link_libraries(th11 PRIVATE Freetype::Freetype)
endif()
target_sources(th11 PRIVATE desktop/Main.cpp portable/sdl/Renderer.cpp ${runtime_sources})
target_compile_definitions(th11 PRIVATE TH_NATIVE_PLATFORM=1 TH_ENABLE_THCRAP=1 TH_ENABLE_THPRAC=1
    NOMINMAX WIN32_LEAN_AND_MEAN IMGUI_DISABLE_WIN32_FUNCTIONS)
target_include_directories(th11 PRIVATE desktop "${EAGLER_COMMON_ROOT}/include" "${imgui}")
target_link_libraries(th11 PRIVATE SDL3::SDL3 SDL3_ttf::SDL3_ttf)

eagler_link_native_gles(th11 TH11_GLES)
eagler_configure_native_compiler(th11)

if(NOT ANDROID)
    eagler_install_native_runtime(th11 FONTS)
endif()
