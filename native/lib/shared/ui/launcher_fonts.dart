import 'package:flutter/widgets.dart';

import 'package:touhouonline/l10n/strings.dart' show LauncherStrings;

enum _HanVariant { simplified, traditional, japanese, korean }

// The system fallback picks Han glyph forms by the UI locale, which draws
// Chinese proxy names with Japanese forms under an English UI on Windows.
const _hanFamilies = <TargetPlatform, Map<_HanVariant, List<String>>>{
  TargetPlatform.windows: {
    _HanVariant.simplified: ['Microsoft YaHei UI'],
    _HanVariant.traditional: ['Microsoft JhengHei UI'],
    _HanVariant.japanese: ['Yu Gothic UI', 'Meiryo UI'],
    _HanVariant.korean: ['Malgun Gothic'],
  },
  TargetPlatform.macOS: {
    _HanVariant.simplified: ['PingFang SC'],
    _HanVariant.traditional: ['PingFang TC'],
    _HanVariant.japanese: ['Hiragino Sans'],
    _HanVariant.korean: ['Apple SD Gothic Neo'],
  },
  TargetPlatform.linux: {
    _HanVariant.simplified: [
      'Noto Sans CJK SC',
      'Noto Sans SC',
      'Source Han Sans SC',
      'WenQuanYi Micro Hei',
    ],
    _HanVariant.traditional: [
      'Noto Sans CJK TC',
      'Noto Sans TC',
      'Source Han Sans TC',
    ],
    _HanVariant.japanese: [
      'Noto Sans CJK JP',
      'Noto Sans JP',
      'Source Han Sans',
    ],
    _HanVariant.korean: [
      'Noto Sans CJK KR',
      'Noto Sans KR',
      'Source Han Sans K',
    ],
  },
};

const _linuxFallback = [
  'Ubuntu',
  'Cantarell',
  'DejaVu Sans',
  'Liberation Sans',
  'Arial',
];

_HanVariant _hanVariantOf(Iterable<Locale> locales) {
  for (final locale in locales) {
    switch (locale.languageCode) {
      case 'zh':
        return _isTraditional(locale)
            ? _HanVariant.traditional
            : _HanVariant.simplified;
      case 'ja':
        return _HanVariant.japanese;
      case 'ko':
        return _HanVariant.korean;
    }
  }
  return _HanVariant.simplified;
}

bool _isTraditional(Locale locale) => switch (locale.scriptCode) {
  'Hant' => true,
  'Hans' => false,
  _ => const {'TW', 'HK', 'MO'}.contains(locale.countryCode),
};

/// The system font a platform draws text at a size in, before the app's own.
({String family, List<String>? fallback}) launcherSystemFontOf(
  TargetPlatform platform, {
  bool display = false,
}) => switch (platform) {
  TargetPlatform.android ||
  TargetPlatform.fuchsia => (family: 'Roboto', fallback: null),
  // Apple switches between SF Pro Display and Text at 20 pt.
  TargetPlatform.iOS => (
    family: display ? 'CupertinoSystemDisplay' : 'CupertinoSystemText',
    fallback: null,
  ),
  TargetPlatform.macOS => (family: '.AppleSystemUIFont', fallback: null),
  TargetPlatform.windows => (family: 'Segoe UI', fallback: null),
  TargetPlatform.linux => (family: 'Roboto', fallback: _linuxFallback),
};

List<String> launcherFontFamilyFallback({
  required TargetPlatform platform,
  required Iterable<Locale> locales,
  String? fontFamily,
}) {
  final system = launcherSystemFontOf(platform);
  return [
    if (fontFamily != null) system.family,
    ...?system.fallback,
    ...?_hanFamilies[platform]?[_hanVariantOf(locales)],
  ];
}

/// The UI font plus the Han fallbacks for every supported launcher language.
({String family, List<String> fallback}) launcherFonts(
  TargetPlatform platform,
  Iterable<Locale> locales,
) => (
  family: launcherSystemFontOf(platform).family,
  fallback: [
    ...{
      ...launcherFontFamilyFallback(platform: platform, locales: locales),
      // Player names can use any supported script, independently of UI language.
      for (final locale in LauncherStrings.supportedLocales)
        ...launcherFontFamilyFallback(platform: platform, locales: [locale]),
    },
  ],
);
