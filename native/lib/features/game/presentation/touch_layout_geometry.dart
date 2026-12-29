import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

Rect touchSafeArea(BuildContext context, Size size) {
  final padding = MediaQuery.viewPaddingOf(context);
  final gestures = MediaQuery.systemGestureInsetsOf(context);
  double inset(double padding, double gesture) =>
      math.max(8, math.max(padding, gesture));
  final left = inset(padding.left, gestures.left);
  final top = inset(padding.top, gestures.top);
  final right = inset(padding.right, gestures.right);
  final bottom = inset(padding.bottom, gestures.bottom);
  return Rect.fromLTWH(
    left,
    top,
    math.max(1, size.width - left - right),
    math.max(1, size.height - top - bottom),
  );
}

double _clampCenter(double center, double extent, double span) {
  final margin = math.min(span / 2, extent / 2 + 6);
  return center.clamp(margin, span - margin);
}

// Web's authored defaults use edge/centre anchors. A captured desktop
// coordinate table cannot be scaled into a phone's landscape layout.
TouchProfile responsiveTouchDefaults(
  TouchTemplate template,
  Size size,
  Rect safe, {
  bool joystick = false,
}) {
  final portrait = size.height > size.width;
  final controls = {...template.defaultProfile.controls};
  void place(
    TouchControl control,
    double left,
    double top,
    double width,
    double height, {
    double scale = 1,
  }) {
    final previous = controls[control]!;
    controls[control] = (
      position: Offset(
        (left + width / 2 - safe.left) / safe.width,
        (top + height / 2 - safe.top) / safe.height,
      ),
      scale: previous.scale * scale,
      priority: previous.priority,
    );
  }

  // Match NativeTouch.cpp. Fit the whole action group in the safe area
  // before positioning each row, so the bottom inset cannot cause overlap.
  final stick = touchControlSize(template, TouchControl.joystick, size);
  final rightStrip = joystick && !portrait ? 52.0 : 0.0;
  final topStrip = joystick && portrait ? 52.0 : 0.0;
  final stacked =
      joystick && portrait && safe.width - 12 < (stick.width + 8 + 168) * .6;
  final across = math.min(
    1.0,
    math.max(1, safe.width - 12 - rightStrip) /
        (joystick && !stacked ? stick.width + 8 + 168 : 168),
  );
  final stickScale = joystick
      ? math.min(across, math.max(1, safe.height - 64) / stick.width)
      : 1.0;
  final availableHeight = math.max(
    1.0,
    safe.height - topStrip - (stacked ? stick.height * stickScale + 8 : 0),
  );
  final scale = math.min(across, math.max(1, availableHeight - 12) / 228);
  double origin(double anchor, double start, double span, double extent) =>
      start +
      _clampCenter(anchor - start + extent / 2, extent, span) -
      extent / 2;
  final left = joystick
      ? safe.right - 6 - rightStrip - 168 * scale
      : origin(portrait ? 8 : 56, safe.left, safe.width, 168 * scale);
  final top = origin(
    portrait ? size.height - 244 : size.height / 2 - 96,
    safe.top + topStrip,
    availableHeight,
    228 * scale,
  );
  for (final (control, x, y, width, height) in [
    (TouchControl.fire, 0, 0, 64, 60),
    (TouchControl.focus, 0, 68, 136, 56),
    (TouchControl.bomb, 0, 132, 96, 96),
    (TouchControl.function, 104, 132, 64, 64),
    if (joystick) (TouchControl.thpracMenu, 72, 14, portrait ? 88 : 96, 32),
  ]) {
    place(
      control,
      left + x * scale,
      top + y * scale,
      width * scale,
      height * scale,
      scale: scale,
    );
  }
  final narrow = size.width <= 760;
  final edge = narrow ? 10.0 : 18.0;
  place(
    TouchControl.joystick,
    edge,
    size.height - edge - stick.height * stickScale,
    stick.width * stickScale,
    stick.height * stickScale,
    scale: stickScale,
  );
  final restart = narrow ? 40.0 : 42.0;
  if (joystick) {
    final pauseY = safe.top + 6 + (portrait && safe.width < 264 ? 52 : 0);
    final beside =
        !portrait &&
        safe.height < stick.height * stickScale + 114 &&
        left >= safe.left + 106;
    place(TouchControl.escape, safe.left + 6, pauseY, 44, 44);
    place(
      TouchControl.restart,
      safe.left + (beside ? 58 : 6),
      pauseY + (beside ? 0 : 52),
      restart,
      restart,
    );
  } else {
    place(TouchControl.escape, 12, 12, 44, 44);
    place(
      TouchControl.restart,
      narrow ? 8 : 10,
      narrow ? 58 : 60,
      restart,
      restart,
    );
    place(
      TouchControl.thpracMenu,
      size.width - (portrait ? 96 : 106),
      size.height / 2 - 50,
      portrait ? 88 : 96,
      32,
    );
  }
  return TouchProfile(controls);
}

Rect touchUtilityBounds(
  Size size,
  Rect safe, {
  required bool magnifier,
  required bool showSettings,
}) {
  final count = 1 + (magnifier ? 1 : 0) + (showSettings ? 1 : 0);
  final length = 52.0 * count;
  final portrait = size.height > size.width;
  return Rect.fromLTWH(
    safe.right - (portrait ? length : 52),
    safe.top,
    portrait ? length : 52,
    portrait ? 52 : length,
  );
}

Size touchControlSize(
  TouchTemplate template,
  TouchControl control,
  Size area,
) => switch (control) {
  TouchControl.joystick => Size.square(area.width <= 760 ? 112 : 128),
  TouchControl.restart => Size.square(area.width <= 760 ? 40 : 42),
  _ => template.controlSizes[control]!,
};

Rect touchControlRect(
  TouchControl control,
  Size area,
  Rect safe,
  TouchTemplate template,
  TouchProfile profile,
) {
  final placement = profile.controls[control]!;
  final base = touchControlSize(template, control, area);
  final scale = math.min(
    placement.scale,
    math.min(
      math.max(1, safe.width - 12) / base.width,
      math.max(1, safe.height - 12) / base.height,
    ),
  );
  final size = base * scale;

  return Rect.fromCenter(
    center: Offset(
      safe.left +
          _clampCenter(
            placement.position.dx * safe.width,
            size.width,
            safe.width,
          ),
      safe.top +
          _clampCenter(
            placement.position.dy * safe.height,
            size.height,
            safe.height,
          ),
    ),
    width: size.width,
    height: size.height,
  );
}

({
  double panelWidth,
  double maximumHeight,
  double rangeX,
  double rangeY,
  Offset panelPosition,
})
touchWorkbenchGeometry(
  Size size,
  Orientation orientation,
  bool collapsed,
  Offset? point,
) {
  final panelWidth = math.min(320.0, math.max(1.0, size.width - 32));
  final maximumHeight = math.min(
    520.0,
    math.max(
      48.0,
      orientation == Orientation.portrait ? size.height / 2 : size.height - 32,
    ),
  );
  final rangeX = math.max(0.0, size.width - panelWidth - 32);
  final rangeY = math.max(
    0.0,
    size.height - (collapsed ? 48 : maximumHeight) - 32,
  );
  final remembered = point == null
      ? Offset(
          orientation == Orientation.portrait
              ? (size.width - panelWidth) / 2
              : math.max(16, size.width - panelWidth - 16),
          orientation == Orientation.portrait ? 76 : 16,
        )
      : Offset(16 + point.dx * rangeX, 16 + point.dy * rangeY);
  final panelPosition = Offset(
    remembered.dx.clamp(16, math.max(16, size.width - panelWidth - 16)),
    remembered.dy.clamp(
      16,
      math.max(16, size.height - (collapsed ? 48 : maximumHeight) - 16),
    ),
  );
  return (
    panelWidth: panelWidth,
    maximumHeight: maximumHeight,
    rangeX: rangeX,
    rangeY: rangeY,
    panelPosition: panelPosition,
  );
}
