import 'dart:async';

import 'package:flutter/foundation.dart';

import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/room/presentation/room_session.dart';

/// Loads and saves one game's launcher settings.
///
/// Holds request state only; messages and navigation stay in the page.
class GameSettingsController extends ChangeNotifier {
  GameSettingsController({
    required this.game,
    required this.multiplayer,
    required GamePreferenceStore store,
    this.room,
    this.readVoice,
    this.saveVoice,
  }) : _store = store {
    store.volumeReceipts.addListener(reload);
    initial = load();
  }

  Game game;
  bool multiplayer;
  GamePreferenceStore _store;
  GamePreferenceStore get store => _store;
  set store(GamePreferenceStore next) {
    if (identical(next, _store)) return;
    _store.volumeReceipts.removeListener(reload);
    _store = next;
    _store.volumeReceipts.addListener(reload);
    reload();
  }

  RoomSession? room;
  final Future<void> Function()? readVoice;
  final Future<void> Function(int)? saveVoice;

  late Future<GamePreferences> initial;
  GamePreferences? updated;
  int _pendingSaves = 0;
  bool get saving => _pendingSaves != 0;
  bool _disposed = false;

  Future<GamePreferences> load() async {
    final settings = await store.load(game, multiplayer: multiplayer);
    if (settings.useGlobalSettings) await readVoice?.call();
    return settings;
  }

  void reload() {
    // Keep the last save visible while the page reads back its own profile.
    final source = store;
    initial = load().then((latest) {
      if (!_disposed && identical(store, source)) updated = latest;
      return latest;
    });
    notify();
  }

  /// A second slider already being dragged can finish while the first saves.
  /// The store serializes the writes. Keep other controls disabled until both finish.
  Future<bool> save(
    GamePreferences settings,
    String name,
    Object value, {
    bool activeSlider = false,
  }) async {
    if (saving && !activeSlider) return false;
    final visible = updated ?? settings;
    final current = name == GamePreferences.scopeKey
        ? visible.useGlobalSettings
        : visible.values[name];
    if (current == value &&
        visible.useGlobalSettings == settings.useGlobalSettings) {
      return true;
    }
    _pendingSaves++;
    notify();
    try {
      final voice = name == 'quickChatVolume' && settings.useGlobalSettings;
      final next = voice
          ? await load()
          : await store.save(
              game,
              name,
              value,
              multiplayer: multiplayer,
              expectedGlobal: settings.useGlobalSettings,
            );
      if (next.useGlobalSettings && !settings.useGlobalSettings) {
        await readVoice?.call();
      }
      if (name != GamePreferences.scopeKey &&
          next.useGlobalSettings != settings.useGlobalSettings) {
        if (!_disposed) updated = next;
        return _disposed;
      }
      if (voice) {
        final save = saveVoice;
        if (save == null) return false;
        await save(value as int);
        return true;
      }
      if (name == 'music' && value != 'midi') {
        unawaited(store.midi.setEnabled(false));
      }
      if (_disposed) return true;
      updated = next;
      notify();
      if (name == GameToggle.touchEnabled.name ||
          name == GamePreferences.scopeKey) {
        final room = this.room;
        if (room != null) unawaited(room.refreshMovement());
      }
      return true;
    } on Exception {
      return _disposed;
    } finally {
      _pendingSaves--;
      notify();
    }
  }

  void notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _store.volumeReceipts.removeListener(reload);
    _disposed = true;
    super.dispose();
  }
}
