import 'package:flutter/services.dart';

import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

/// The launcher passes a snapshot. Android owns the game Activity and its
/// process; no Flutter engine is created in the game process.
class NativeGameSession {
  static bool _fireEnabled = true;
  static const _channel = MethodChannel('touhouonline/native-game');

  static Future<(int, int)?> refreshLimit() async {
    final rates = await _channel.invokeListMethod<int>('refreshLimit');
    return rates == null ? null : (rates[0], rates[1]);
  }

  static Future<void> openDisplaySettings() =>
      _channel.invokeMethod<void>('openDisplaySettings');

  Future<String?> roomGeneration(String game) =>
      _channel.invokeMethod<String>('roomGeneration', game);

  Future<bool> launch({
    required String game,
    required bool multiplayer,
    required String dataPath,
    required String userDataPath,
    required String? replayPath,
    String? musicPath,
    String? languagePath,
    required Map<String, Object> preferences,
    required bool useGlobalSettings,
    required String keyboard,
    required List<String> gamepads,
    required TouchConfiguration touch,
    required String locale,
    required double density,
    Map<String, Object>? roomStart,
    Future<void> Function(Map<String, Object>)? onPreferencesChanged,
  }) async {
    final launch = <String, Object?>{
      'game': game,
      'multiplayer': multiplayer,
      'dataPath': dataPath,
      'userDataPath': userDataPath,
      'replayPath': replayPath,
      'musicPath': ?musicPath,
      'languagePath': ?languagePath,
      'preferences': preferences,
      'roomStart': ?roomStart,
    };
    final effectivePreferences = {...preferences};
    final recovered = await _channel.invokeMapMethod<String, Object?>(
      'recoverPreferences',
      game,
    );
    final restored = <String, Object>{};
    // Receipts predating profiles were written for an individual title.
    final sameProfile =
        (recovered?['useGlobalSettings'] ?? false) == useGlobalSettings;
    for (final key in const ['bgmVolume', 'sfxVolume']) {
      if (recovered?[key] case final int value) {
        if (sameProfile && recovered?['initial_$key'] == preferences[key]) {
          effectivePreferences[key] = value;
          restored[key] = value;
        }
      }
    }
    if (restored.isNotEmpty) await onPreferencesChanged?.call(restored);
    await _channel.invokeMethod<void>('completePreferences', game);
    Map<String, Object?>? result;
    PlatformException? failure;
    try {
      result = await _channel.invokeMapMethod<String, Object?>('launch', {
        ...launch,
        'preferences': effectivePreferences,
        'keyboard': keyboard,
        'gamepads': gamepads,
        'touch': touch.runtimeConfig(
          game: game,
          preferences: effectivePreferences,
          useGlobalSettings: useGlobalSettings,
          locale: locale,
          density: density,
          fireEnabled: _fireEnabled,
        ),
      });
    } on PlatformException catch (error) {
      failure = error;
      final details = error.details;
      if (details is Map) result = Map<String, Object?>.from(details);
    }
    if (result?['fireEnabled'] case final bool fire) _fireEnabled = fire;
    if (result != null) {
      await onPreferencesChanged?.call({
        for (final key in const ['bgmVolume', 'sfxVolume'])
          if (result[key] case final int value) key: value,
      });
      await _channel.invokeMethod<void>('completePreferences', game);
    }
    if (failure != null) throw failure;
    return result?['started'] == true;
  }
}
