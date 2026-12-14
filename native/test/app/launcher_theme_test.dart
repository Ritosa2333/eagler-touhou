import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_fonts.dart';
import 'package:touhouonline/shared/ui/launcher_motion.dart';
import 'package:touhouonline/shared/ui/launcher_palette.dart';
import 'package:touhouonline/shared/ui/launcher_theme.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

const _light = <String, int>{
  'primary': 0xFFA93648,
  'onPrimary': 0xFFFFFFFF,
  'primaryContainer': 0xFFFFD9E0,
  'onPrimaryContainer': 0xFF703345,
  'primaryFixed': 0xFFFFD9E0,
  'primaryFixedDim': 0xFFFFB1C4,
  'onPrimaryFixed': 0xFF3A071A,
  'onPrimaryFixedVariant': 0xFF703345,
  'secondary': 0xFF75565D,
  'onSecondary': 0xFFFFFFFF,
  'secondaryContainer': 0xFFFFD9E0,
  'onSecondaryContainer': 0xFF5B3F46,
  'secondaryFixed': 0xFFFFD9E0,
  'secondaryFixedDim': 0xFFE3BDC5,
  'onSecondaryFixed': 0xFF2B151B,
  'onSecondaryFixedVariant': 0xFF5B3F46,
  'tertiary': 0xFF7B5733,
  'onTertiary': 0xFFFFFFFF,
  'tertiaryContainer': 0xFFFFDCBF,
  'onTertiaryContainer': 0xFF60401E,
  'tertiaryFixed': 0xFFFFDCBF,
  'tertiaryFixedDim': 0xFFEDBD92,
  'onTertiaryFixed': 0xFF2D1600,
  'onTertiaryFixedVariant': 0xFF60401E,
  'error': 0xFFBA1A1A,
  'onError': 0xFFFFFFFF,
  'errorContainer': 0xFFFFDAD6,
  'onErrorContainer': 0xFF93000A,
  'surface': 0xFFF7F7F8,
  'onSurface': 0xFF27272D,
  'surfaceDim': 0xFFE1D8D8,
  'surfaceBright': 0xFFFFFFFF,
  'surfaceContainerLowest': 0xFFFFFFFF,
  'surfaceContainerLow': 0xFFF2F2F4,
  'surfaceContainer': 0xFFF7F7F8,
  'surfaceContainerHigh': 0xFFEEEEF1,
  'surfaceContainerHighest': 0xFFEAEAF0,
  'onSurfaceVariant': 0xFF66666F,
  'outline': 0xFF8B8B9C,
  'outlineVariant': 0xFFE1E1E6,
  'shadow': 0xFF000000,
  'scrim': 0xFF000000,
  'inverseSurface': 0xFF382E30,
  'onInverseSurface': 0xFFFEEDEF,
  'inversePrimary': 0xFFFFB1C4,
  'surfaceTint': 0xFF8D4A5C,
};

const _dark = <String, int>{
  'primary': 0xFFECAAB2,
  'onPrimary': 0xFF232428,
  'primaryContainer': 0xFF703345,
  'onPrimaryContainer': 0xFFFFD9E0,
  'primaryFixed': 0xFFFFD9E0,
  'primaryFixedDim': 0xFFFFB1C4,
  'onPrimaryFixed': 0xFF3A071A,
  'onPrimaryFixedVariant': 0xFF703345,
  'secondary': 0xFFE3BDC5,
  'onSecondary': 0xFF422930,
  'secondaryContainer': 0xFF5B3F46,
  'onSecondaryContainer': 0xFFFFD9E0,
  'secondaryFixed': 0xFFFFD9E0,
  'secondaryFixedDim': 0xFFE3BDC5,
  'onSecondaryFixed': 0xFF2B151B,
  'onSecondaryFixedVariant': 0xFF5B3F46,
  'tertiary': 0xFFEDBD92,
  'onTertiary': 0xFF472A0A,
  'tertiaryContainer': 0xFF60401E,
  'onTertiaryContainer': 0xFFFFDCBF,
  'tertiaryFixed': 0xFFFFDCBF,
  'tertiaryFixedDim': 0xFFEDBD92,
  'onTertiaryFixed': 0xFF2D1600,
  'onTertiaryFixedVariant': 0xFF60401E,
  'error': 0xFFFFB4AB,
  'onError': 0xFF690005,
  'errorContainer': 0xFF93000A,
  'onErrorContainer': 0xFFFFDAD6,
  'surface': 0xFF17181B,
  'onSurface': 0xFFECECEF,
  'surfaceDim': 0xFF161213,
  'surfaceBright': 0xFF303138,
  'surfaceContainerLowest': 0xFF110D0E,
  'surfaceContainerLow': 0xFF1B1C20,
  'surfaceContainer': 0xFF212227,
  'surfaceContainerHigh': 0xFF292A30,
  'surfaceContainerHighest': 0xFF303138,
  'onSurfaceVariant': 0xFFB0B0B9,
  'outline': 0xFFA8A9B4,
  'outlineVariant': 0xFF37383F,
  'shadow': 0xFF000000,
  'scrim': 0xFF000000,
  'inverseSurface': 0xFFEFDFE1,
  'onInverseSurface': 0xFF382E30,
  'inversePrimary': 0xFF8D4A5C,
  'surfaceTint': 0xFFFFB1C4,
};

final _roles = <(String, Color Function(ColorScheme))>[
  ('primary', (c) => c.primary),
  ('onPrimary', (c) => c.onPrimary),
  ('primaryContainer', (c) => c.primaryContainer),
  ('onPrimaryContainer', (c) => c.onPrimaryContainer),
  ('primaryFixed', (c) => c.primaryFixed),
  ('primaryFixedDim', (c) => c.primaryFixedDim),
  ('onPrimaryFixed', (c) => c.onPrimaryFixed),
  ('onPrimaryFixedVariant', (c) => c.onPrimaryFixedVariant),
  ('secondary', (c) => c.secondary),
  ('onSecondary', (c) => c.onSecondary),
  ('secondaryContainer', (c) => c.secondaryContainer),
  ('onSecondaryContainer', (c) => c.onSecondaryContainer),
  ('secondaryFixed', (c) => c.secondaryFixed),
  ('secondaryFixedDim', (c) => c.secondaryFixedDim),
  ('onSecondaryFixed', (c) => c.onSecondaryFixed),
  ('onSecondaryFixedVariant', (c) => c.onSecondaryFixedVariant),
  ('tertiary', (c) => c.tertiary),
  ('onTertiary', (c) => c.onTertiary),
  ('tertiaryContainer', (c) => c.tertiaryContainer),
  ('onTertiaryContainer', (c) => c.onTertiaryContainer),
  ('tertiaryFixed', (c) => c.tertiaryFixed),
  ('tertiaryFixedDim', (c) => c.tertiaryFixedDim),
  ('onTertiaryFixed', (c) => c.onTertiaryFixed),
  ('onTertiaryFixedVariant', (c) => c.onTertiaryFixedVariant),
  ('error', (c) => c.error),
  ('onError', (c) => c.onError),
  ('errorContainer', (c) => c.errorContainer),
  ('onErrorContainer', (c) => c.onErrorContainer),
  ('surface', (c) => c.surface),
  ('onSurface', (c) => c.onSurface),
  ('surfaceDim', (c) => c.surfaceDim),
  ('surfaceBright', (c) => c.surfaceBright),
  ('surfaceContainerLowest', (c) => c.surfaceContainerLowest),
  ('surfaceContainerLow', (c) => c.surfaceContainerLow),
  ('surfaceContainer', (c) => c.surfaceContainer),
  ('surfaceContainerHigh', (c) => c.surfaceContainerHigh),
  ('surfaceContainerHighest', (c) => c.surfaceContainerHighest),
  ('onSurfaceVariant', (c) => c.onSurfaceVariant),
  ('outline', (c) => c.outline),
  ('outlineVariant', (c) => c.outlineVariant),
  ('shadow', (c) => c.shadow),
  ('scrim', (c) => c.scrim),
  ('inverseSurface', (c) => c.inverseSurface),
  ('onInverseSurface', (c) => c.onInverseSurface),
  ('inversePrimary', (c) => c.inversePrimary),
  ('surfaceTint', (c) => c.surfaceTint),
];

void main() {
  test('one palette backs both brightnesses', () {
    for (final (brightness, expected) in [
      (Brightness.light, _light),
      (Brightness.dark, _dark),
    ]) {
      final scheme = launcherColorScheme(brightness);
      expect(scheme.brightness, brightness);
      for (final (name, read) in _roles) {
        expect(
          read(scheme).toARGB32(),
          expected[name],
          reason: '${brightness.name}.$name',
        );
      }
    }
  });

  test('theme wires palette, fonts, geometry, and navigation', () {
    final fonts = (
      family: 'Test Family',
      fallback: <String>['Test Fallback'],
    );
    final theme = launcherTheme(
      brightness: Brightness.light,
      fonts: fonts,
      pageTransitions: const PageTransitionsTheme(),
      navigationBarHeight: 64,
    );
    expect(theme.colorScheme, launcherColorScheme(Brightness.light));
    expect(theme.useMaterial3, isTrue);
    expect(theme.visualDensity, VisualDensity.standard);
    expect(theme.textTheme.bodyMedium?.fontFamily, 'Test Family');
    expect(theme.textTheme.bodyMedium?.fontFamilyFallback, ['Test Fallback']);
    for (final style in [
      theme.filledButtonTheme.style!,
      theme.outlinedButtonTheme.style!,
      theme.textButtonTheme.style!,
    ]) {
      final overlay = style.overlayColor!;
      expect(style, LauncherControl.geometry.copyWith(overlayColor: overlay));
      expect(overlay.resolve({}), Colors.transparent);
      expect(
        overlay.resolve({WidgetState.hovered}),
        theme.colorScheme.onSurface.withValues(alpha: .04),
      );
      expect(
        overlay.resolve({WidgetState.pressed, WidgetState.hovered}),
        theme.colorScheme.onSurface.withValues(alpha: .10),
      );
    }
    expect(theme.dialogTheme.shape, LauncherShape.md);
    expect(theme.navigationBarTheme.height, 64);
  });

  test('platform fonts keep the documented families and Han fallbacks', () {
    expect(launcherSystemFontOf(TargetPlatform.windows).family, 'Segoe UI');
    expect(launcherSystemFontOf(TargetPlatform.macOS).family, '.AppleSystemUIFont');
    expect(launcherSystemFontOf(TargetPlatform.linux).family, 'Roboto');
    expect(launcherSystemFontOf(TargetPlatform.iOS).family, 'CupertinoSystemText');
    expect(
      launcherSystemFontOf(TargetPlatform.iOS, display: true).family,
      'CupertinoSystemDisplay',
    );

    List<String> fallback(TargetPlatform platform, Locale locale) =>
        launcherFontFamilyFallback(
          platform: platform,
          locales: [locale],
        );

    expect(fallback(TargetPlatform.windows, const Locale('zh', 'CN')), [
      'Microsoft YaHei UI',
    ]);
    expect(fallback(TargetPlatform.windows, const Locale('zh', 'TW')), [
      'Microsoft JhengHei UI',
    ]);
    expect(fallback(TargetPlatform.windows, const Locale('ja')), [
      'Yu Gothic UI',
      'Meiryo UI',
    ]);
    expect(fallback(TargetPlatform.macOS, const Locale('ko')), [
      'Apple SD Gothic Neo',
    ]);
    expect(
      launcherFontFamilyFallback(
        platform: TargetPlatform.windows,
        locales: const [Locale('zh', 'CN')],
        fontFamily: 'App Face',
      ),
      ['Segoe UI', 'Microsoft YaHei UI'],
    );
    expect(
      fallback(TargetPlatform.linux, const Locale('zh', 'CN')),
      contains('Noto Sans CJK SC'),
    );
  });

  testWidgets('text roles keep the design scale', (tester) async {
    final fonts = (
      family: 'Test Family',
      fallback: <String>['Test Fallback'],
    );
    late BuildContext context;
    await tester.pumpWidget(
      MaterialApp(
        theme: launcherTheme(
          brightness: Brightness.light,
          fonts: fonts,
          pageTransitions: const PageTransitionsTheme(),
          navigationBarHeight: 64,
        ),
        home: Builder(
          builder: (value) {
            context = value;
            return const SizedBox.shrink();
          },
        ),
      ),
    );

    void check(
      LauncherTextStyle style,
      double size,
      double leading,
      FontWeight weight,
    ) {
      final text = style.of(context);
      expect(text.fontSize, size, reason: style.name);
      expect(text.height, leading / size, reason: style.name);
      expect(text.fontWeight, weight, reason: style.name);
      expect(text.letterSpacing, 0, reason: style.name);
      expect(text.inherit, isFalse, reason: style.name);
      expect(text.color, launcherColorScheme(Brightness.light).onSurface);
      expect(text.fontFamily, 'Test Family');
      expect(text.fontFamilyFallback, ['Test Fallback']);
      expect(text.leadingDistribution, TextLeadingDistribution.even);
    }

    check(LauncherTextStyle.title2, 22, 28, FontWeight.w400);
    check(LauncherTextStyle.headline, 17, 22, FontWeight.w600);
    check(LauncherTextStyle.body, 17, 22, FontWeight.w400);
    check(LauncherTextStyle.subheadline, 15, 20, FontWeight.w400);
    check(LauncherTextStyle.footnote, 13, 18, FontWeight.w400);
    expect(
      LauncherTextStyle.headline.of(context, emphasized: true).fontWeight,
      FontWeight.w600,
    );
    expect(
      LauncherTextStyle.subheadline.of(context, emphasized: true).fontWeight,
      FontWeight.w600,
    );
    expect(
      LauncherTextStyle.title2.of(context, emphasized: true).fontWeight,
      FontWeight.w700,
    );
  });

  test('motion tokens keep the documented timings', () {
    expect(LauncherMotion.fadeTabDuration, const Duration(milliseconds: 220));
    expect(LauncherMotion.fadeTabCurve, Curves.easeInOut);
    expect(LauncherMotion.unfoldDuration, const Duration(milliseconds: 367));
    expect(LauncherMotion.unfoldCurve.transform(0), closeTo(0, 1e-9));
    expect(LauncherMotion.unfoldCurve.transform(1), closeTo(1, 1e-9));
  });
}
