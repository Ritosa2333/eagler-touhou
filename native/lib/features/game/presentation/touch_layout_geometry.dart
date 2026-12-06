import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

// Web's authored defaults use edge/centre anchors. A captured desktop
// coordinate table cannot be scaled into a phone's landscape layout.
TouchProfile responsiveTouchDefaults(TouchTemplate template, Size size) {
  final portrait = size.height > size.width;
  final safe = Rect.fromLTWH(
    8,
    8,
    math.max(1, size.width - 16),
    math.max(1, size.height - 16),
  );
  final controls = {...template.defaultProfile.controls};
  void place(
    TouchControl control,
    double left,
    double top,
    double width,
    double height,
  ) {
    final previous = controls[control]!;
    controls[control] = (
      position: Offset(
        (left + width / 2 - safe.left) / safe.width,
        (top + height / 2 - safe.top) / safe.height,
      ),
      scale: previous.scale,
      priority: previous.priority,
    );
  }

  final left = portrait ? 8.0 : 56.0;
  place(
    TouchControl.focus,
    left,
    portrait ? size.height - 176 : size.height / 2 - 28,
    136,
    56,
  );
  place(
    TouchControl.fire,
    left,
    portrait ? size.height - 244 : size.height / 2 - 96,
    64,
    60,
  );
  place(
    TouchControl.bomb,
    left,
    portrait ? size.height - 112 : size.height / 2 + 36,
    96,
    96,
  );
  final narrow = size.width <= 760;
  final stick = touchControlSize(template, TouchControl.joystick, size);
  final edge = narrow ? 10.0 : 18.0;
  place(
    TouchControl.joystick,
    edge,
    size.height - edge - stick.height,
    stick.width,
    stick.height,
  );
  place(TouchControl.escape, 12, 12, 44, 44);
  place(
    TouchControl.restart,
    narrow ? 8 : 10,
    narrow ? 58 : 60,
    narrow ? 40 : 42,
    narrow ? 40 : 42,
  );
  place(
    TouchControl.thpracMenu,
    size.width - (portrait ? 96 : 106),
    size.height / 2 - 50,
    portrait ? 88 : 96,
    32,
  );
  return TouchProfile(controls);
}

Rect touchUtilityBounds(Size size, bool magnifier) {
  final length = 52.0 * (magnifier ? 3 : 2);
  final portrait = size.height > size.width;
  return Rect.fromLTWH(
    size.width - (portrait ? length + 8 : 60),
    8,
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
  TouchTemplate template,
  TouchProfile profile,
) {
  final placement = profile.controls[control]!;
  final base = touchControlSize(template, control, area);
  final safe = Rect.fromLTWH(
    8,
    8,
    math.max(1, area.width - 16),
    math.max(1, area.height - 16),
  );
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
          (placement.position.dx * safe.width).clamp(
            size.width / 2 + 6,
            math.max(size.width / 2 + 6, safe.width - size.width / 2 - 6),
          ),
      safe.top +
          (placement.position.dy * safe.height).clamp(
            size.height / 2 + 6,
            math.max(size.height / 2 + 6, safe.height - size.height / 2 - 6),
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
