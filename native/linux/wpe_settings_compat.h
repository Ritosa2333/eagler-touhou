// WPE WebKit 2.54 renamed WPE_SETTING_DISABLE_ANIMATIONS to
// WPE_SETTING_REDUCED_MOTION. flutter_inappwebview_linux 0.1.0-beta.1 still
// uses the old name; map it for system headers that only expose the new one.
#pragma once

#ifndef WPE_SETTING_DISABLE_ANIMATIONS
// Same string as WPE_SETTING_REDUCED_MOTION in WPE WebKit 2.54+.
#define WPE_SETTING_DISABLE_ANIMATIONS "/wpe-platform/reduced-motion"
#endif
