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
  ColorScheme? colorScheme,
}) {
  final colors = colorScheme ?? launcherColorScheme(brightness);
  final press = ButtonStyle(
    overlayColor: WidgetStateProperty.resolveWith((states) {
      if (states.contains(WidgetState.pressed)) {
        return colors.onSurface.withValues(alpha: .10);
      }
      if (states.contains(WidgetState.hovered)) {
        return colors.onSurface.withValues(alpha: .04);
      }
      return Colors.transparent;
    }),
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: colors,
    splashFactory: NoSplash.splashFactory,
    splashColor: Colors.transparent,
    highlightColor: colors.onSurface.withValues(alpha: .10),
    hoverColor: colors.onSurface.withValues(alpha: .04),
    visualDensity: VisualDensity.standard,
    pageTransitionsTheme: pageTransitions,
    fontFamily: fonts.family,
    fontFamilyFallback: fonts.fallback,
    filledButtonTheme: FilledButtonThemeData(
      style: LauncherControl.geometry.merge(press),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: LauncherControl.geometry.merge(press),
    ),
    textButtonTheme: TextButtonThemeData(
      style: LauncherControl.geometry.merge(press),
    ),
    iconButtonTheme: IconButtonThemeData(style: press),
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
}
