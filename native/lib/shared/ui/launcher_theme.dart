import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_motion.dart';
import 'package:touhouonline/shared/ui/launcher_palette.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

/// Builds the launcher's single Material theme from the shared palette.
///
/// [pageTransitions] and [navigationBarHeight] stay parameters because they
/// belong to app navigation, not to the shared design tokens.
ThemeData launcherTheme({
  required Brightness brightness,
  required ({String family, List<String> fallback}) fonts,
  required PageTransitionsTheme pageTransitions,
  required double navigationBarHeight,
}) => ThemeData(
  useMaterial3: true,
  colorScheme: launcherColorScheme(brightness),
  visualDensity: VisualDensity.standard,
  pageTransitionsTheme: pageTransitions,
  fontFamily: fonts.family,
  fontFamilyFallback: fonts.fallback,
  filledButtonTheme: const FilledButtonThemeData(
    style: LauncherControl.geometry,
  ),
  outlinedButtonTheme: const OutlinedButtonThemeData(
    style: LauncherControl.geometry,
  ),
  textButtonTheme: const TextButtonThemeData(style: LauncherControl.geometry),
  dialogTheme: const DialogThemeData(shape: LauncherShape.md),
  expansionTileTheme: ExpansionTileThemeData(
    expansionAnimationStyle: AnimationStyle(
      duration: LauncherMotion.unfoldDuration,
      curve: LauncherMotion.unfoldCurve,
      reverseCurve: FlippedCurve(LauncherMotion.unfoldCurve),
    ),
  ),
  navigationBarTheme: NavigationBarThemeData(height: navigationBarHeight),
);
