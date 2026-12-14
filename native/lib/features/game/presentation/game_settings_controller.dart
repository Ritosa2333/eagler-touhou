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
    required this.store,
    this.room,
    this.saveVoice,
  }) {
    initial = load();
  }

  Game game;
  bool multiplayer;
  GamePreferenceStore store;
  RoomSession? room;
  final Future<void> Function(int)? saveVoice;

  late Future<GamePreferences> initial;
  GamePreferences? updated;
  bool saving = false;
  bool _disposed = false;

  Future<GamePreferences> load() => store.load(game, multiplayer: multiplayer);

  void reload() {
    initial = load();
    notify();
  }

  /// Returns false only when the store rejected the write.
  Future<bool> save(GamePreferences settings, String name, Object value) async {
    final current = name == GamePreferences.scopeKey
        ? settings.useGlobalSettings
        : settings.values[name];
    if (saving || current == value) return true;
    saving = true;
    notify();
    try {
      if (name == 'quickChatVolume' && settings.useGlobalSettings) {
        final save = saveVoice;
        if (save == null) return false;
        await save(value as int);
        return true;
      }
      final next = await store.save(
        game,
        name,
        value,
        multiplayer: multiplayer,
      );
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
      if (!_disposed) {
        saving = false;
        notify();
      }
    }
  }

  void notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
