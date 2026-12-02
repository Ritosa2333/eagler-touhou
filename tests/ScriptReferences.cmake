function(th10_configure_reference_test target cpp)
    set(softfloat "${cpp}/rebuild/third_party/softfloat.c")
    target_sources(${target} PRIVATE "${cpp}/game/Arithmetic.cpp" "${cpp}/game/GameMath.cpp" "${softfloat}")
    target_compile_features(${target} PRIVATE cxx_std_17 c_std_11)
    target_include_directories(${target} PRIVATE "${cpp}")
    set_property(SOURCE "${softfloat}" APPEND PROPERTY COMPILE_DEFINITIONS SOFTFLOAT_FAST_INT64 INLINE_LEVEL=5)
    if(MSVC)
        target_compile_options(${target} PRIVATE /UNDEBUG)
    else()
        target_compile_options(${target} PRIVATE -UNDEBUG -fno-strict-aliasing -ffp-contract=off)
    endif()
    add_test(NAME ${target} COMMAND ${target})
    set_tests_properties(${target} PROPERTIES TIMEOUT 30)
endfunction()

function(th10_add_script_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/script-reference-test.cpp"
        "${cpp}/game/EclProgram.cpp" "${cpp}/game/EclResources.cpp"
        "${cpp}/game/EclInterpreter.cpp" "${cpp}/game/EclContext.cpp" "${cpp}/game/EclStack.cpp")
    th10_configure_reference_test(${target} "${cpp}")
endfunction()

function(th10_add_animation_reference_test target cpp)
    add_executable(${target} "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/animation-reference-test.cpp")
    foreach(source AnmVm AnmVariables AnmFile AnmScript AnmResources AnmTexture
            AnmManager AnmFrame AnmRegistry AnmSystems AnmDistortion AnmInterpreter
            Timer Interpolation Rng UpdateChain)
        target_sources(${target} PRIVATE "${cpp}/game/${source}.cpp")
    endforeach()
    target_compile_definitions(${target} PRIVATE TH_NATIVE_PLATFORM=1 ${ARGN})
    th10_configure_reference_test(${target} "${cpp}")
endfunction()
