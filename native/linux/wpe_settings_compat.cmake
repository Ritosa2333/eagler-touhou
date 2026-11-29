# Keep flutter_inappwebview_linux building against WPE WebKit 2.54+.
function(launcher_align_wpe_settings_compat)
  set(_plugin flutter_inappwebview_linux_plugin)
  if(NOT TARGET ${_plugin})
    message(FATAL_ERROR "The launcher requires the Linux InAppWebView plugin")
  endif()
  get_target_property(_upstream ${_plugin} SOURCE_DIR)
  file(STRINGS "${_upstream}/../pubspec.yaml" _version REGEX "^version:")
  if(NOT _version STREQUAL "version: 0.1.0-beta.1")
    message(FATAL_ERROR "Review the WPE settings compat shim before changing its pinned version")
  endif()
  target_compile_options(${_plugin} PRIVATE
    "-include${CMAKE_CURRENT_LIST_DIR}/wpe_settings_compat.h")
endfunction()

launcher_align_wpe_settings_compat()
