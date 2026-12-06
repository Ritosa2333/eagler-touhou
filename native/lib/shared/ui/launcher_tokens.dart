import 'package:flutter/widgets.dart';

/// Corner radii used by the launcher's own design, in logical pixels.
abstract final class LauncherCorner {
  static const double none = 0;
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 16;
  static const double lg = 20;
  static const double xl = 24;
  static const double xxl = 28;
  static const double full = 1000;
}

abstract final class LauncherRadius {
  static const BorderRadius none = BorderRadius.zero;
  static const BorderRadius xs = BorderRadius.all(
    Radius.circular(LauncherCorner.xs),
  );
  static const BorderRadius sm = BorderRadius.all(
    Radius.circular(LauncherCorner.sm),
  );
  static const BorderRadius md = BorderRadius.all(
    Radius.circular(LauncherCorner.md),
  );
  static const BorderRadius lg = BorderRadius.all(
    Radius.circular(LauncherCorner.lg),
  );
  static const BorderRadius xl = BorderRadius.all(
    Radius.circular(LauncherCorner.xl),
  );
  static const BorderRadius xxl = BorderRadius.all(
    Radius.circular(LauncherCorner.xxl),
  );
  static const BorderRadius full = BorderRadius.all(
    Radius.circular(LauncherCorner.full),
  );

  static BorderRadius all(double corner) => BorderRadius.circular(corner);

  static BorderRadius top(double corner) =>
      BorderRadius.vertical(top: Radius.circular(corner));

  static BorderRadius vertical({
    double top = LauncherCorner.none,
    double bottom = LauncherCorner.none,
  }) => BorderRadius.vertical(
    top: Radius.circular(top),
    bottom: Radius.circular(bottom),
  );
}

/// The launcher's rounded-superellipse shapes, shared by controls and panels.
abstract final class LauncherShape {
  static const RoundedSuperellipseBorder none = RoundedSuperellipseBorder();
  static const RoundedSuperellipseBorder xs = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.xs,
  );
  static const RoundedSuperellipseBorder sm = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.sm,
  );
  static const RoundedSuperellipseBorder md = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.md,
  );
  static const RoundedSuperellipseBorder lg = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.lg,
  );
  static const RoundedSuperellipseBorder xl = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.xl,
  );
  static const RoundedSuperellipseBorder xxl = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.xxl,
  );
  static const RoundedSuperellipseBorder full = RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.full,
  );
  static const CircleBorder circle = CircleBorder();

  static RoundedSuperellipseBorder all(double corner) =>
      RoundedSuperellipseBorder(borderRadius: LauncherRadius.all(corner));

  static RoundedSuperellipseBorder top(double corner) =>
      RoundedSuperellipseBorder(borderRadius: LauncherRadius.top(corner));

  static RoundedSuperellipseBorder vertical({
    double top = LauncherCorner.none,
    double bottom = LauncherCorner.none,
  }) => RoundedSuperellipseBorder(
    borderRadius: LauncherRadius.vertical(top: top, bottom: bottom),
  );

  static RoundedSuperellipseBorder of(BorderRadius borderRadius) =>
      RoundedSuperellipseBorder(borderRadius: borderRadius);
}
