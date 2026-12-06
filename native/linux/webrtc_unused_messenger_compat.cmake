# flutter_webrtc 1.6.3 stores a host messenger that only Windows reads.
# Linux still sets the global; Clang -Werror treats that as unused-but-set-global.
function(launcher_align_webrtc_unused_messenger_compat)
  set(_plugin flutter_webrtc_plugin)
  if(NOT TARGET ${_plugin})
    message(FATAL_ERROR "The launcher requires the flutter_webrtc plugin")
  endif()
  get_target_property(_upstream ${_plugin} SOURCE_DIR)
  file(STRINGS "${_upstream}/../pubspec.yaml" _version REGEX "^version:")
  if(NOT _version STREQUAL "version: 1.6.3")
    message(FATAL_ERROR "Review the WebRTC unused-messenger compat before changing its pinned version")
  endif()
  target_compile_options(${_plugin} PRIVATE
    -Wno-unused-but-set-variable)
endfunction()

launcher_align_webrtc_unused_messenger_compat()
