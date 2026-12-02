import 'package:material_ui/material_ui.dart';
import 'package:prism_ui/prism_ui.dart' as prism;

import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/shared/ui/launcher_fonts.dart';
import 'package:touhouonline/shared/ui/launcher_palette.dart';

final _unfoldCurve = prism.SpringCurve(
  prism.UnfoldMotion.spring,
  seconds: .367,
);

final _palettes = <Brightness, prism.ColorScheme>{};

// Prism still reads its own ColorScheme type. This adapter exposes the single
// launcher palette to it until the remaining prism widgets are replaced.
prism.ColorScheme _palette(Brightness brightness) =>
    _palettes.putIfAbsent(brightness, () {
      final colors = launcherColorScheme(brightness);
      return prism.ColorScheme(
        brightness: colors.brightness,
        primary: colors.primary,
        onPrimary: colors.onPrimary,
        primaryContainer: colors.primaryContainer,
        onPrimaryContainer: colors.onPrimaryContainer,
        primaryFixed: colors.primaryFixed,
        primaryFixedDim: colors.primaryFixedDim,
        onPrimaryFixed: colors.onPrimaryFixed,
        onPrimaryFixedVariant: colors.onPrimaryFixedVariant,
        secondary: colors.secondary,
        onSecondary: colors.onSecondary,
        secondaryContainer: colors.secondaryContainer,
        onSecondaryContainer: colors.onSecondaryContainer,
        secondaryFixed: colors.secondaryFixed,
        secondaryFixedDim: colors.secondaryFixedDim,
        onSecondaryFixed: colors.onSecondaryFixed,
        onSecondaryFixedVariant: colors.onSecondaryFixedVariant,
        tertiary: colors.tertiary,
        onTertiary: colors.onTertiary,
        tertiaryContainer: colors.tertiaryContainer,
        onTertiaryContainer: colors.onTertiaryContainer,
        tertiaryFixed: colors.tertiaryFixed,
        tertiaryFixedDim: colors.tertiaryFixedDim,
        onTertiaryFixed: colors.onTertiaryFixed,
        onTertiaryFixedVariant: colors.onTertiaryFixedVariant,
        error: colors.error,
        onError: colors.onError,
        errorContainer: colors.errorContainer,
        onErrorContainer: colors.onErrorContainer,
        surface: colors.surface,
        onSurface: colors.onSurface,
        surfaceDim: colors.surfaceDim,
        surfaceBright: colors.surfaceBright,
        surfaceContainerLowest: colors.surfaceContainerLowest,
        surfaceContainerLow: colors.surfaceContainerLow,
        surfaceContainer: colors.surfaceContainer,
        surfaceContainerHigh: colors.surfaceContainerHigh,
        surfaceContainerHighest: colors.surfaceContainerHighest,
        onSurfaceVariant: colors.onSurfaceVariant,
        outline: colors.outline,
        outlineVariant: colors.outlineVariant,
        shadow: colors.shadow,
        scrim: colors.scrim,
        inverseSurface: colors.inverseSurface,
        onInverseSurface: colors.onInverseSurface,
        inversePrimary: colors.inversePrimary,
        surfaceTint: colors.surfaceTint,
      );
    });

/// Applies the configured wallpaper panel opacity to a Prism workspace.
class LauncherPrismPanel extends StatelessWidget {
  const LauncherPrismPanel({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (!LauncherBackdrop.active(context)) return child;
    final theme = prism.Theme.of(context);
    final colors = theme.colorScheme;
    Color panel(Color fill) =>
        LauncherBackdrop.tint(context, BackgroundLayer.panel, fill);
    return prism.Theme(
      data: theme.copyWith(
        colorScheme: colors.copyWith(
          surfaceContainerLow: panel(colors.surfaceContainerLow),
          surfaceContainer: panel(colors.surfaceContainer),
          surfaceContainerHigh: panel(colors.surfaceContainerHigh),
          surfaceContainerHighest: panel(colors.surfaceContainerHighest),
        ),
      ),
      child: child,
    );
  }
}

/// Provides Prism components with the launcher palette and viewport metrics.
class LauncherPrismScope extends StatelessWidget {
  const LauncherPrismScope({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final size = MediaQuery.sizeOf(context);
    final mobile = size.width <= launcherCompactWidth;
    final fonts = launcherFonts(theme.platform, [
      Localizations.localeOf(context),
      ...WidgetsBinding.instance.platformDispatcher.locales,
    ]);
    final inheritedIcons = IconTheme.of(context);
    return ExpansionTileTheme(
      data: ExpansionTileTheme.of(context).copyWith(
        expansionAnimationStyle: MediaQuery.disableAnimationsOf(context)
            ? AnimationStyle.noAnimation
            : AnimationStyle(
                duration: const Duration(milliseconds: 367),
                curve: _unfoldCurve,
                reverseCurve: FlippedCurve(_unfoldCurve),
              ),
      ),
      child: prism.Theme(
        data: prism.ThemeData(
          colorScheme: _palette(theme.brightness),
          platform: theme.platform,
          fontFamily: fonts.family,
          fontFamilyFallback: fonts.fallback,
          tapTargetSize: mobile ? prism.TapTargetSize.padded : null,
        ),
        child: IconTheme(
          data: inheritedIcons,
          child: prism.ViewScope(
            size: size,
            isMobile: mobile,
            child: Builder(
              builder: (context) => prism.MeasureScope(
                measure: prism.Measure.of(
                  context,
                  MediaQuery.textScalerOf(context).scale(1),
                ),
                child: child,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
