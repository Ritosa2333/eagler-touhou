import 'package:flutter/services.dart';
import 'package:uuid/uuid.dart';

import 'package:touhouonline/features/game/data/game_volume_session.dart';
import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/domain/game_launch_status.dart';

/// The launcher passes a snapshot. Android owns the game Activity and its
/// process; no Flutter engine is created in the game process.
class NativeGameSession {
  static bool _running = false;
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

  Future<GameLaunchStatus> launch({
    required String game,
    required bool multiplayer,
    required String dataPath,
    required String userDataPath,
    bool languageScoped = false,
    required String? replayPath,
    String? contentPath,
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
    GameVolumeSession? volumeSession,
    VoidCallback? onFirstFrame,
  }) async {
    // Recovery and acknowledgement are part of the same launch. The Android
    // bridge guards individual calls, but another caller can enter between them.
    if (_running) throw PlatformException(code: 'game_busy');
    _running = true;
    try {
      final launch = <String, Object?>{
        'game': game,
        'multiplayer': multiplayer,
        'dataPath': dataPath,
        'userDataPath': userDataPath,
        if (languageScoped) 'languageScoped': true,
        'replayPath': replayPath,
        'contentPath': ?contentPath,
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
      final restored = <String, int>{};
      // Receipts predating profiles were written for an individual title.
      final sameProfile =
          (recovered?['useGlobalSettings'] ?? false) == useGlobalSettings;
      for (final key in const ['bgmVolume', 'sfxVolume']) {
        if (recovered?[key] case final int value) {
          if (sameProfile &&
              recovered?['initial_$key'] == preferences[key] &&
              value >= 0 &&
              value <= 100 &&
              value != preferences[key]) {
            restored[key] = value;
          }
        }
      }
      final previous = recovered?['volumeRun'] as String?;
      final accepted = await volumeSession?.prepare(restored, previous);
      effectivePreferences.addAll(accepted ?? restored);
      await _complete(game, previous);
      final presentationRun =
          !multiplayer && roomStart == null && replayPath == null
          ? volumeSession?.run ?? const Uuid().v4()
          : null;
      var presented = false;
      void firstFrame(Object? run) {
        if (presentationRun == null || run != presentationRun || presented) {
          return;
        }
        presented = true;
        onFirstFrame?.call();
      }

      Map<String, Object?>? result;
      PlatformException? failure;
      try {
        if (presentationRun != null) {
          _channel.setMethodCallHandler((call) async {
            if (call.method != 'firstFrame') throw MissingPluginException();
            firstFrame(call.arguments);
          });
        }
        result = await _channel.invokeMapMethod<String, Object?>('launch', {
          'presentationRun': ?presentationRun,
          ...launch,
          'preferences': effectivePreferences,
          'keyboard': keyboard,
          'gamepads': gamepads,
          'touch': {
            if (volumeSession != null) 'volumeRun': volumeSession.run,
            ...touch.runtimeConfig(
              game: game,
              preferences: effectivePreferences,
              useGlobalSettings: useGlobalSettings,
              locale: locale,
              density: density,
              fireEnabled: _fireEnabled,
            ),
          },
        });
      } on PlatformException catch (error) {
        failure = error;
        final details = error.details;
        if (details is Map) result = Map<String, Object?>.from(details);
      } finally {
        if (presentationRun != null) _channel.setMethodCallHandler(null);
      }
      // Activity completion can arrive before the live notification.
      // Old native libraries omit the receipt and retain their exit semantics.
      final receipt =
          presentationRun != null &&
              result != null &&
              result['presentationRun'] == presentationRun
          ? result['presented']
          : null;
      if (receipt == true) firstFrame(presentationRun);
      final owner = result?['volumeRun'] as String?;
      if (failure == null && result?['cancelled'] == true) {
        // A cancellation has no final preferences. Discard this launch's
        // pending file without accepting any values from a late receipt.
        final run = volumeSession?.run;
        if (owner == null || owner == run) {
          await volumeSession?.finish(const {}, run);
          await _complete(game, run);
        }
        return GameLaunchStatus.cancelled;
      }
      if (result != null && (owner == null || owner == volumeSession?.run)) {
        if (result['fireEnabled'] case final bool fire) _fireEnabled = fire;
        await volumeSession?.finish({
          for (final key in const ['bgmVolume', 'sfxVolume'])
            if (result[key] case final int value
                when value >= 0 &&
                    value <= 100 &&
                    value != effectivePreferences[key])
              key: value,
        }, owner);
        await _complete(game, owner);
      }
      if (failure != null) throw failure;
      if (receipt == false && !presented) return GameLaunchStatus.cancelled;
      return result?['started'] == true
          ? GameLaunchStatus.started
          : GameLaunchStatus.nativeRuntimeUnavailable;
    } finally {
      _running = false;
    }
  }

  Future<void> _complete(String game, String? run) =>
      _channel.invokeMethod<void>(
        'completePreferences',
        run == null ? game : {'game': game, 'volumeRun': run},
      );
}
