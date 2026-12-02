function(th10_configure_reference_test target cpp numeric)
    if(numeric)
        set(softfloat "${cpp}/rebuild/third_party/softfloat.c")
        target_sources(${target} PRIVATE "${cpp}/game/Arithmetic.cpp" "${cpp}/game/GameMath.cpp" "${softfloat}")
        set_property(SOURCE "${softfloat}" APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
    endif()
    target_compile_features(${target} PRIVATE cxx_std_17 c_std_11)
    target_include_directories(${target} PRIVATE "${cpp}")
    if(MSVC)
        target_compile_options(${target} PRIVATE /UNDEBUG)
    else()
        target_compile_options(${target} PRIVATE -UNDEBUG -fno-strict-aliasing -ffp-contract=off)
    endif()
    add_test(NAME ${target} COMMAND ${target} ${ARGN})
    set_tests_properties(${target} PROPERTIES TIMEOUT 30)
endfunction()

function(th10_add_script_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/script-reference-test.cpp"
        "${cpp}/game/EclProgram.cpp" "${cpp}/game/EclResources.cpp"
        "${cpp}/game/EclInterpreter.cpp" "${cpp}/game/EclContext.cpp" "${cpp}/game/EclStack.cpp")
    th10_configure_reference_test(${target} "${cpp}" TRUE)
endfunction()

function(th10_add_animation_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/animation-reference-test.cpp")
    foreach(source AnmVm AnmVariables AnmFile AnmScript AnmResources AnmTexture
            AnmManager AnmFrame AnmRegistry AnmSystems AnmDistortion AnmInterpreter
            Timer Interpolation Rng UpdateChain)
        target_sources(${target} PRIVATE "${cpp}/game/${source}.cpp")
    endforeach()
    target_compile_definitions(${target} PRIVATE TH_NATIVE_PLATFORM=1 ${ARGN})
    th10_configure_reference_test(${target} "${cpp}" TRUE)
endfunction()

function(th10_add_audio_reference_test target cpp)
    if(NOT TARGET SDL3::SDL3)
        find_package(SDL3 3.2 CONFIG REQUIRED)
    endif()
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/audio-reference-test.cpp"
        "${cpp}/platform/Audio.cpp" "${cpp}/platform/AudioExports.cpp"
        "${cpp}/platform/FileSystem.cpp" "${cpp}/sdl/AudioHost.cpp")
    foreach(source SoundBuffer SoundStream SoundResources SoundSources WaveReader
            AudioManager AudioControl AudioDevice AudioWorkers AudioResources
            ArchiveLifecycle ResourceArchive ResourceCodec ResourceEncoder ResourceFiles Rng)
        target_sources(${target} PRIVATE "${cpp}/game/${source}.cpp")
    endforeach()
    target_include_directories(${target} PRIVATE "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../../../common/include")
    target_compile_definitions(${target} PRIVATE TH_SDL3=1 TH_NATIVE_PLATFORM=1 ${ARGN})
    target_link_libraries(${target} PRIVATE SDL3::SDL3)
    if(MINGW AND CMAKE_SIZEOF_VOID_P EQUAL 4)
        target_compile_options(${target} PRIVATE -msse2 -mfpmath=sse)
    endif()
    th10_configure_reference_test(${target} "${cpp}" TRUE)
    if(WIN32)
        get_target_property(sdl_type SDL3::SDL3 TYPE)
        if(sdl_type STREQUAL "SHARED_LIBRARY")
            set_property(TEST ${target} APPEND PROPERTY ENVIRONMENT_MODIFICATION
                "PATH=path_list_prepend:$<TARGET_FILE_DIR:SDL3::SDL3>")
        endif()
    endif()
endfunction()

function(th10_add_stage_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/stage-reference-test.cpp")
    foreach(source StageResources StageScript FogInterpolation Timer Interpolation GraphicsMath UpdateChain)
        target_sources(${target} PRIVATE "${cpp}/game/${source}.cpp")
    endforeach()
    target_compile_definitions(${target} PRIVATE TH_NATIVE_PLATFORM=1 ${ARGN})
    if(MINGW AND CMAKE_SIZEOF_VOID_P EQUAL 4)
        target_compile_options(${target} PRIVATE -msse2 -mfpmath=sse)
    endif()
    th10_configure_reference_test(${target} "${cpp}" TRUE)
endfunction()

function(th10_add_menu_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/menu-reference-test.cpp"
        "${cpp}/platform/MenuData.cpp")
    target_compile_definitions(${target} PRIVATE TH_NATIVE_PLATFORM=1 ${ARGN})
    th10_configure_reference_test(${target} "${cpp}" FALSE)
endfunction()

function(th10_add_runtime_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/runtime-reference-test.cpp"
        "${cpp}/game/TextFormat.cpp" "${cpp}/game/ArchiveStreams.cpp"
        "${cpp}/game/PlayerShotCallbacks.cpp")
    target_compile_definitions(${target} PRIVATE TH_NATIVE_PLATFORM=1 ${ARGN})
    th10_configure_reference_test(${target} "${cpp}" TRUE)
endfunction()
