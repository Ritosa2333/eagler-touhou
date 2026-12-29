# The recovered game has hundreds of fixed 32-bit offsets and packed pointer
# fields. Keep the original source selection and ABI on every target. No game
# code is loaded from the user's archive or translated at application startup.
include("${EAGLER_COMMON_ROOT}/cmake/NativeWasmCore.cmake")
find_program(TH20_NODE node REQUIRED NO_CMAKE_FIND_ROOT_PATH)
find_program(TH20_EMCC NAMES emcc emcc.bat HINTS "$ENV{EMSDK}/upstream/emscripten"
    REQUIRED NO_CMAKE_FIND_ROOT_PATH)
find_program(TH20_EMXX NAMES em++ em++.bat HINTS "$ENV{EMSDK}/upstream/emscripten"
    REQUIRED NO_CMAKE_FIND_ROOT_PATH)
find_path(SIMDE_INCLUDE_DIR simde/wasm/simd128.h HINTS "${WABT_ROOT}/include"
    REQUIRED NO_CMAKE_FIND_ROOT_PATH)

set(builder "${CMAKE_CURRENT_SOURCE_DIR}/portable/build.mjs")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    "${builder}" "${CMAKE_CURRENT_SOURCE_DIR}/../../tools/build/runtime-inputs.mjs")
file(GLOB_RECURSE inventory CONFIGURE_DEPENDS "src/*.cpp" "web/cpp/*.cpp")
execute_process(COMMAND "${TH20_NODE}" "${builder}" --print-inputs
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
    OUTPUT_VARIABLE inputs COMMAND_ERROR_IS_FATAL ANY)
function(th20_list key)
    string(JSON data GET "${inputs}" "${key}")
    string(JSON length LENGTH "${data}")
    math(EXPR last "${length} - 1")
    set(values "")
    foreach(i RANGE 0 ${last})
        string(JSON value GET "${data}" ${i})
        list(APPEND values "${value}")
    endforeach()
    set(${key} "${values}" PARENT_SCOPE)
endfunction()
th20_list(translationUnits)
th20_list(compilerFlags)
# Native FreeType and ImGui belong to the host. Emscripten supplies the SDL
# declarations only. Linking its browser SDL library would add DOM imports.
list(REMOVE_ITEM compilerFlags --use-port=sdl3_ttf)
list(TRANSFORM compilerFlags REPLACE "^-fexceptions$" "-fwasm-exceptions")
list(FIND compilerFlags "-std=c++20" language_index)
if(language_index LESS 0)
    message(FATAL_ERROR "Missing TH20 C++ flags in the Web build inputs")
endif()
list(SUBLIST compilerFlags 0 ${language_index} c_flags)
list(APPEND c_flags -std=c11 -DSOFTFLOAT_FAST_INT64 -DINLINE_LEVEL=5)
set(work "${CMAKE_CURRENT_BINARY_DIR}/core32")
file(MAKE_DIRECTORY "${work}")
function(th20_response name)
    set(lines "")
    foreach(item IN LISTS ARGN)
        string(APPEND lines "\"${item}\"\n")
    endforeach()
    file(CONFIGURE OUTPUT "${work}/${name}.rsp" CONTENT "${lines}" @ONLY NEWLINE_STYLE UNIX)
endfunction()
th20_response(c ${c_flags})
th20_response(cxx ${compilerFlags} -DTH20_NATIVE_HOST=1 -DEAGLER_NATIVE_WASM_CORE=1
    -fno-vectorize -fno-slp-vectorize)

# Custom compiler invocations do not automatically inherit the Android
# host's Ninja job pools. Respect the same limits on cold and incremental builds.
if(CMAKE_GENERATOR MATCHES "Ninja")
    if(CMAKE_JOB_POOL_COMPILE)
        set(compile_pool JOB_POOL "${CMAKE_JOB_POOL_COMPILE}")
    endif()
    if(CMAKE_JOB_POOL_LINK)
        set(link_pool JOB_POOL "${CMAKE_JOB_POOL_LINK}")
    endif()
endif()
set(objects "")
foreach(file IN LISTS translationUnits)
    if(file MATCHES "/third_party/imgui/")
        continue()
    elseif(file STREQUAL "web/cpp/sdl/FontHost.cpp")
        set(file "portable/native/CoreFonts.cpp")
    endif()
    if(file MATCHES "[.]c$")
        set(compiler "${TH20_EMCC}")
        set(flags "${work}/c.rsp")
    else()
        set(compiler "${TH20_EMXX}")
        set(flags "${work}/cxx.rsp")
    endif()
    string(SHA256 key "${file}")
    string(SUBSTRING "${key}" 0 16 id)
    set(object "${work}/${id}.o")
    list(APPEND objects "${object}")
    set(source "${CMAKE_CURRENT_SOURCE_DIR}/${file}")
    add_custom_command(OUTPUT "${object}" COMMENT "TH20 core: ${file}"
        COMMAND "${compiler}" "@${flags}" -MMD -MF "${object}.d" -c "${source}" -o "${object}"
        DEPENDS "${compiler}" "${flags}" "${source}" DEPFILE "${object}.d" ${compile_pool} VERBATIM)
endforeach()
th20_response(objects ${objects})
set(module "${work}/th20.wasm")
# SDL/GLES, fonts and system services remain imports. The native linker
# requires an implementation of every imported symbol in the generated code.
add_custom_command(OUTPUT "${module}"
    COMMAND "${TH20_EMXX}" -O1 -fwasm-exceptions -msimd128 -sSUPPORT_LONGJMP=wasm
        -sSTANDALONE_WASM -sERROR_ON_UNDEFINED_SYMBOLS=0 -sFILESYSTEM=0
        -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=8388608
        --no-entry "@${work}/objects.rsp" --use-port=zlib -o "${module}"
    DEPENDS "${TH20_EMXX}" "${work}/objects.rsp" ${objects} ${link_pool} VERBATIM)
eagler_add_wasm_core(th20_core th20 "${module}" core PARTS 32 EXCEPTIONS)
target_include_directories(th20_core SYSTEM PUBLIC "${SIMDE_INCLUDE_DIR}")
if(NOT MSVC)
    target_compile_options(th20_core PRIVATE -fno-strict-aliasing)
endif()
