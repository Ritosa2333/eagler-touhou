find_program(TH128_NODE node REQUIRED)
set(th128_normal "${CMAKE_CURRENT_LIST_DIR}/..")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${th128_normal}/tools/build-runtime.mjs")

function(th128_add_core target root)
    # Use the same explicit source selection as the browser. The source tree
    # also contains standalone research and practice files outside this ABI.
    execute_process(COMMAND "${TH128_NODE}" --input-type=module -e
        "import {describeCoreInputs} from './tools/build-runtime.mjs'; console.log(describeCoreInputs().translationUnits.join(';'))"
        WORKING_DIRECTORY "${th128_normal}" OUTPUT_VARIABLE units
        OUTPUT_STRIP_TRAILING_WHITESPACE COMMAND_ERROR_IS_FATAL ANY)
    list(TRANSFORM units PREPEND "${root}/")
    add_library(${target} STATIC ${units} "${th128_normal}/portable/SoundJournal.cpp")
    target_include_directories(${target} PUBLIC "${root}/src")
    target_compile_features(${target} PUBLIC cxx_std_20)
    set_target_properties(${target} PROPERTIES CXX_EXTENSIONS OFF POSITION_INDEPENDENT_CODE ON)
    if(MSVC)
        target_compile_options(${target} PRIVATE /utf-8 /fp:strict /bigobj)
    else()
        target_compile_options(${target} PRIVATE -fno-fast-math -ffp-contract=off -fexceptions)
    endif()
endfunction()

include(CTest)
function(th128_test_core target)
    if(BUILD_TESTING AND NOT CMAKE_CROSSCOMPILING)
        add_executable(${target}_test "${th128_normal}/../../tests/th128/native-core.cpp")
        target_link_libraries(${target}_test PRIVATE ${target})
        if(ARGN)
            target_compile_definitions(${target}_test PRIVATE ${ARGN})
        endif()
        add_test(NAME ${target} COMMAND ${target}_test)
    endif()
endfunction()
