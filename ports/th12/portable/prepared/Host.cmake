# Both native modes consume the existing TH12PK01 container using the same
# directory callbacks as the SDL host. The Web shell owns its own mount.
function(th12_enable_prepared target)
  if(EMSCRIPTEN OR NINTENDO_SWITCH)
    return()
  endif()
  set(prepared "${CMAKE_CURRENT_FUNCTION_LIST_DIR}")
  target_sources(${target} PRIVATE "${prepared}/Content.cpp" "${prepared}/Presentation.cpp" "${prepared}/Tables.cpp")
  set(consumers "${TH12_SDL_DIR}/Game.cpp" "${TH12_SDL_DIR}/Platform.cpp" "${TH12_SDL_DIR}/WebLanguagePack.cpp")
  set_property(SOURCE ${consumers} APPEND PROPERTY COMPILE_DEFINITIONS TH12_PREPARED_CONTENT=1)
  set_property(SOURCE ${consumers} APPEND PROPERTY INCLUDE_DIRECTORIES "${prepared}")
endfunction()
