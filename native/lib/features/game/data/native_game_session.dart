import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show Orientation;

import 'package:touhouonline/features/game/data/touch_preferences.dart';

/// The launcher passes a snapshot. Android owns the game Activity and its
/// process; no Flutter engine is created in the game process.
class NativeGameSession {
  static bool _fireEnabled = true;
  static const _channel = MethodChannel('touhouonline/native-game');

  Future<String?> roomGeneration(String game) =>
      _channel.invokeMethod<String>('roomGeneration', game);

  Future<bool> launch({
    required String game,
    required bool multiplayer,
    required String dataPath,
    required String userDataPath,
    required String? replayPath,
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
        'touch': {
          'schema': 'eagler-touhou/native-touch/1',
          'fireEnabled': _fireEnabled,
          'useGlobalSettings': useGlobalSettings,
          if (touch.catalog.functionKeys[game] case final Map action)
            'functionKey': action,
          'enabled': preferences['touchEnabled'] == true,
          'magnifierEnabled': preferences['magnifierEnabled'] == true,
          'locale': locale.startsWith('ja')
              ? 2
              : locale.startsWith('en')
              ? 1
              : 0,
          'density': density,
          'options': touch.options.toJson(),
          'profiles': {
            for (final direction in Orientation.values)
              direction.name: _profile(touch, direction),
          },
        },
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

  Map<String, Object> _profile(
    TouchConfiguration touch,
    Orientation direction,
  ) {
    final template = touch.templates[direction]!;
    final profile = touch.layouts[direction] ?? template.defaultProfile;
    return {
      'custom': touch.layouts.containsKey(direction),
      'viewport': {'x': profile.viewportX},
      'controls': {
        for (final entry in profile.controls.entries)
          entry.key.name: {
            'x': entry.value.position.dx,
            'y': entry.value.position.dy,
            'scale': entry.value.scale,
            'priority': entry.value.priority,
            'width': template.controlSizes[entry.key]!.width,
            'height': template.controlSizes[entry.key]!.height,
          },
      },
    };
  }
}
