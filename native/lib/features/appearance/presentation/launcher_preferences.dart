import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/shared/domain/room_common.dart';

import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/room/domain/room_phrases.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_locale.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';

class LauncherPreferences extends ChangeNotifier {
  LauncherPreferences(
    this._storage,
    this.theme,
    this.lessMotion, {
    this.language = LauncherLanguage.simplifiedChinese,
    LauncherBackground? background,
    int quickChatVolume = 100,
    List<String>? quickChatSlots,
  }) : background = background ?? LauncherBackground(_storage),
       _quickChatVolume = quickChatVolume.clamp(0, 100),
       _quickChatSlots = List.unmodifiable(
         quickChatSlots?.length == quickChatSlotCount &&
                 quickChatSlots!.every(roomPhrases.containsKey)
             ? quickChatSlots
             : roomPhrases.keys.take(quickChatSlotCount),
       );

  static const _languageKey = 'launcher.language';
  static const _slotsKey = 'launcher.quick-chat-slots';
  static const quickChatSlotCount = 9;
  final KeyValueStore _storage;
  final LauncherBackground background;
  ThemeMode theme;
  bool lessMotion;
  LauncherLanguage language;
  int _quickChatVolume;
  List<String> _quickChatSlots;

  int get quickChatVolume => _quickChatVolume;
  List<String> get quickChatSlots => _quickChatSlots;

  static Future<LauncherPreferences> load(KeyValueStore storage) async {
    final storedTheme = await storage.getString('launcher.theme');
    final storedLanguage = await storage.getString(_languageKey);
    final theme = switch (storedTheme) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
    final background = LauncherBackground(storage);
    await background.restore();
    return LauncherPreferences(
      storage,
      theme,
      await storage.getBool('launcher.less-motion') ?? false,
      language: LauncherLanguage.values.firstWhere(
        (entry) => entry.tag == storedLanguage,
        orElse: () => LauncherLanguage.simplifiedChinese,
      ),
      background: background,
      quickChatVolume: await storage.getInt(quickChatVolumeKey) ?? 100,
      quickChatSlots: await storage.getStringList(_slotsKey),
    );
  }

  Future<void> setLanguage(LauncherLanguage value) async {
    if (language == value) return;
    await _storage.setString(_languageKey, value.tag);
    language = value;
    notifyListeners();
  }

  Future<void> setTheme(ThemeMode value) async {
    if (theme == value) return;
    theme = value;
    notifyListeners();
    await _storage.setString('launcher.theme', value.name);
  }

  Future<void> setLessMotion(bool value) async {
    if (lessMotion == value) return;
    lessMotion = value;
    notifyListeners();
    await _storage.setBool('launcher.less-motion', value);
  }

  /// The game profile read has already refreshed the shared desktop store.
  Future<void> readQuickChatVolume() async {
    final saved = await _storage.getInt(quickChatVolumeKey);
    if (saved != null) _showQuickChatVolume(saved.clamp(0, 100));
  }

  Future<void> setQuickChatVolume(int value) async {
    value = value.clamp(0, 100);
    // A different launcher may have changed the value since this page opened.
    await _storage.commitInt(quickChatVolumeKey, value);
    _showQuickChatVolume(value);
  }

  void _showQuickChatVolume(int value) {
    if (value == _quickChatVolume) return;
    _quickChatVolume = value;
    notifyListeners();
  }

  Future<void> setQuickChatSlot(int index, String phrase) async {
    if (index < 0 ||
        index >= quickChatSlotCount ||
        !roomPhrases.containsKey(phrase) ||
        _quickChatSlots[index] == phrase) {
      return;
    }
    final updated = [..._quickChatSlots]..[index] = phrase;
    await _storage.setStringList(_slotsKey, updated);
    _quickChatSlots = List.unmodifiable(updated);
    notifyListeners();
  }
}
