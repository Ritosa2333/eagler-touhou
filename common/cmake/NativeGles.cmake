include_guard(GLOBAL)
include("${CMAKE_CURRENT_LIST_DIR}/NativeCompiler.cmake")

# Keep existing SDK cache arguments while using CMake's GLES import target.
function(eagler_link_native_gles target prefix)
    if(ANDROID)
        find_library(${prefix}_LIBRARY GLESv3 REQUIRED)
        target_link_libraries(${target} PRIVATE "${${prefix}_LIBRARY}")
        return()
    endif()
    set(${prefix}_ROOT "" CACHE PATH "Optional GLES SDK with include/ and lib/ or lib/<architecture>/")
    if(${prefix}_ROOT)
        eagler_native_architecture(architecture)
        find_path(${prefix}_INCLUDE GLES3/gl3.h
            HINTS "${${prefix}_ROOT}/include" NO_DEFAULT_PATH REQUIRED)
        find_library(${prefix}_LIBRARY NAMES GLESv3 GLESv2 libGLESv2
            HINTS "${${prefix}_ROOT}/lib/${architecture}" "${${prefix}_ROOT}/lib"
            NO_DEFAULT_PATH REQUIRED)
    endif()
    if(${prefix}_INCLUDE)
        set(OPENGL_GLES3_INCLUDE_DIR "${${prefix}_INCLUDE}")
    endif()
    if(${prefix}_LIBRARY)
        set(OPENGL_gles3_LIBRARY "${${prefix}_LIBRARY}")
    endif()
    find_package(OpenGL REQUIRED COMPONENTS GLES3)
    target_link_libraries(${target} PRIVATE OpenGL::GLES3)
endfunction()
