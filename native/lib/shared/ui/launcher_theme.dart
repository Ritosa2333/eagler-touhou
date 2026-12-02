import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_palette.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

TextStyle launcherSectionTitle(BuildContext context) =>
    Theme.of(context).textTheme.titleMedium!.copyWith(
      fontSize: 19,
      fontWeight: FontWeight.w700,
      letterSpacing: 0,
      height: 1.4,
      leadingDistribution: TextLeadingDistribution.even,
    );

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
  navigationBarTheme: NavigationBarThemeData(height: navigationBarHeight),
);
