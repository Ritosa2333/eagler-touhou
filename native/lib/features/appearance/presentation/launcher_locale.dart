import 'package:material_ui/material_ui.dart';

enum LauncherLanguage {
  simplifiedChinese('zh-CN', '简体中文', Locale('zh')),
  english('en', 'English', Locale('en')),
  japanese('ja', '日本語', Locale('ja'));

  const LauncherLanguage(this.tag, this.label, this.locale);

  final String tag;
  final String label;
  final Locale locale;
}
