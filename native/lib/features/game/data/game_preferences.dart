import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/game/data/external_midi.dart';
import 'package:touhouonline/features/game/data/gamepad_preferences.dart';
import 'package:touhouonline/features/game/data/keyboard_layouts.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';

enum GameToggle {
  frameLimit60Enabled(true),
  vsyncEnabled(true),
  pixelPerfectEnabled(false),
  focusHitboxEnabled(false),
  faithBarEnabled(false),
  th02RapidFire(true),
  th03RapidFire(true),
  th03FocusEnabled(true),
  th03FocusPointEnabled(true),
  touchEnabled(false),
  alwaysHitbox(false),
  magnifierEnabled(false),
  thpracEnabled(false),
  th075NativeResolution(false),
  multiplayerLocalPlayerVisibility(false);

  const GameToggle(this.defaultValue);

  final bool defaultValue;

  bool available(Game game, {required bool multiplayer}) => switch (this) {
    frameLimit60Enabled => game.settings.highRefresh,
    vsyncEnabled =>
      game.settings.runtime(multiplayer)?.flags.contains('vsync') == true,
    focusHitboxEnabled => game.settings.features.contains('focusHitbox'),
    faithBarEnabled => game.id == 'th10',
    th02RapidFire => game.id == 'th02',
    th03RapidFire || th03FocusPointEnabled => game.id == 'th03',
    th03FocusEnabled => game.id == 'th03' && !multiplayer,
    thpracEnabled => !multiplayer && game.settings.features.contains('thprac'),
    th075NativeResolution => multiplayer && game.id == 'th075',
    multiplayerLocalPlayerVisibility => multiplayer,
    _ => true,
  };
}

enum Th05DisplayOption {
  phaseMarkers,
  phaseStars,
  phaseTimeout,
  timeoutAsTime,
  numericDream,
  numericPower;

  bool canChange(Map<String, Object> display) => switch (this) {
    phaseMarkers || phaseTimeout => display['bossBar'] == 'native',
    phaseStars => display['bossBar'] == 'eosd',
    timeoutAsTime => display['phaseTimeout'] == true,
    _ => true,
  };
}

class GamePreferences {
  GamePreferences._(this.values);

  static const th05DisplayKey = 'th05MultiplayerDisplay';
  static const th05BossBars = ['native', 'eosd', 'ring'];

  static Map<String, Object> _th05Display(Object? value) {
    final saved = value is Map ? value : const <String, Object>{};
    final bar = th05BossBars.contains(saved['bossBar'])
        ? saved['bossBar'] as String
        : th05BossBars.first;
    return Map.unmodifiable({
      'bossBar': bar,
      'phaseMarkers': bar == 'native' && saved['phaseMarkers'] == true,
      'phaseStars': bar == 'eosd' && saved['phaseStars'] == true,
      'phaseTimeout': bar != 'native' || saved['phaseTimeout'] == true,
      'timeoutAsTime': saved['timeoutAsTime'] == true,
      'numericDream': saved['numericDream'] == true,
      'numericPower': saved['numericPower'] == true,
    });
  }

  static List<String> musicModes(Game game, {required bool multiplayer}) {
    final settings = game.settings;
    final flags = settings.runtime(multiplayer)?.flags;
    if (flags == null || flags.contains('oggFull')) {
      return settings.music;
    }
    return settings.music.where((mode) => mode != 'ogg-full').toList();
  }

  factory GamePreferences.resolve(
    Game game, {
    required bool multiplayer,
    Map<String, dynamic> stored = const {},
  }) {
    final capabilities = game.settings;
    final switches = <String, Object>{
      for (final toggle in GameToggle.values)
        if (toggle.available(game, multiplayer: multiplayer))
          toggle.name: stored[toggle.name] is bool
              ? stored[toggle.name] as bool
              : toggle == GameToggle.vsyncEnabled
              ? defaultTargetPlatform != TargetPlatform.windows
              : toggle == GameToggle.thpracEnabled || toggle.defaultValue,
    };
    final languages = capabilities.languages.map((entry) => entry.id);
    final defaultLanguage = languages.contains('lang_zh-hans')
        ? 'lang_zh-hans'
        : languages.firstOrNull ?? 'ja';
    final savedLanguage = stored['language'];
    final savedMusic = stored['music'];
    final music = musicModes(game, multiplayer: multiplayer);
    final scales = capabilities.renderScales;
    final storedScale = stored['renderScale'];
    return GamePreferences._(
      Map.unmodifiable({
        ...switches,
        'bgmVolume': _volume(stored['bgmVolume']),
        'sfxVolume': _volume(stored['sfxVolume']),
        'language': languages.contains(savedLanguage)
            ? savedLanguage!
            : defaultLanguage,
        'music': music.contains(savedMusic) ? savedMusic! : music.first,
        'gameVersion': 'original',
        if (capabilities.music.contains('midi'))
          'externalMidiDeviceId': stored['externalMidiDeviceId'] is String
              ? stored['externalMidiDeviceId'] as String
              : '',
        if (multiplayer && game.id == 'th05')
          th05DisplayKey: _th05Display(stored[th05DisplayKey]),
        if (scales.isNotEmpty)
          'renderScale': scales.contains(storedScale)
              ? storedScale!
              : scales.first,
      }),
    );
  }

  final Map<String, Object> values;

  GamePreferences forLaunch({required bool externalMidiEnabled}) =>
      values.containsKey('externalMidiDeviceId')
      ? GamePreferences._(
          Map.unmodifiable({
            ...values,
            'externalMidiEnabled':
                externalMidiEnabled && values['music'] == 'midi',
          }),
        )
      : this;

  Map<String, Object>? get th05Display =>
      values[th05DisplayKey] as Map<String, Object>?;

  bool enabled(GameToggle toggle) => values[toggle.name] as bool? ?? false;

  static int _volume(Object? value) =>
      value is num && value.isFinite ? value.round().clamp(0, 100) : 100;
}

class GamePreferenceStore {
  GamePreferenceStore(this._storage, {ExternalMidi? midi})
    : midi = midi ?? ExternalMidi(),
      keyboard = KeyboardLayoutStore(_storage),
      gamepad = GamepadPreferenceStore(_storage),
      localDuel = LocalDuelStore(_storage),
      touch = TouchPreferenceStore(_storage);
  final KeyValueStore _storage;
  final ExternalMidi midi;
  final KeyboardLayoutStore keyboard;
  final GamepadPreferenceStore gamepad;
  final LocalDuelStore localDuel;
  final TouchPreferenceStore touch;
  static const _deviceKeys = {'vsyncEnabled', 'frameLimit60Enabled'};
  String get _device => 'game-options.v2.device.${defaultTargetPlatform.name}';
  String _game(Game game) => 'game-options.v2.${game.id}';
  Future<void> _tail = Future.value();

  // Both modes may update one record. Serialize the read/modify/write, including
  // late receipts from a game that was already running when the user edited it.
  Future<T> _run<T>(Future<T> Function() action) {
    final result = _tail.then((_) => action());
    _tail = result.then<void>((_) {}, onError: (Object _) {});
    return result;
  }

  Future<Map<String, dynamic>?> _read(String key) async {
    final raw = await _storage.getString(key);
    if (raw == null) return null;
    try {
      final data = jsonDecode(raw);
      if (data is Map<String, dynamic>) return data;
    } on FormatException {
      // A damaged record must not prevent opening another game or mode.
    }
    return null;
  }

  Future<Map<String, dynamic>> _record(Game game) async {
    final key = _game(game);
    final current = await _read(key);
    if (current != null) return current;
    final legacy = 'game-options.v1.${game.id}';
    final single = await _read('$legacy.singleplayer');
    final multi = await _read('$legacy.multiplayer');
    if (single == null && multi == null) return {};
    // An old installation could explicitly choose different values. Only a
    // new edit of that field should collapse the difference.
    final record = <String, dynamic>{
      'shared': {...?multi, ...?single},
      if (single != null && multi != null)
        'multiplayer': {
          for (final field in multi.entries)
            if (single.containsKey(field.key) &&
                single[field.key] != field.value)
              field.key: field.value,
        },
    };
    await _storage.setString(key, jsonEncode(record));
    return record;
  }

  Map<String, dynamic> _fields(Object? value) =>
      value is Map<String, dynamic> ? value : {};

  Future<GamePreferences> load(Game game, {required bool multiplayer}) =>
      _run(() => _update(game, multiplayer, const {}));

  Future<GamePreferences> save(
    Game game,
    String name,
    Object value, {
    required bool multiplayer,
  }) => _run(() => _update(game, multiplayer, {name: value}));

  Future<void> applyVolumes(
    Game game,
    Map<String, Object> values,
    Map<String, Object?> baseline, {
    required bool multiplayer,
  }) => _run(() async {
    await _update(game, multiplayer, {
      for (final key in const ['bgmVolume', 'sfxVolume'])
        if (values[key] is int && values[key] != baseline[key])
          key: values[key]!,
    }, baseline: baseline);
  });

  Future<GamePreferences> _update(
    Game game,
    bool multiplayer,
    Map<String, Object> changes, {
    Map<String, Object?>? baseline,
  }) async {
    final record = await _record(game);
    final shared = _fields(record['shared']);
    final overrides = _fields(record['multiplayer']);
    final device = await _read(_device) ?? {};
    GamePreferences resolve() => GamePreferences.resolve(
      game,
      multiplayer: multiplayer,
      stored: {...shared, if (multiplayer) ...overrides, ...device},
    );
    final current = resolve();
    final keys = changes.keys
        .where(
          (key) =>
              current.values.containsKey(key) &&
              (baseline == null || current.values[key] == baseline[key]),
        )
        .toList();
    if (keys.isEmpty) return current;
    final next = GamePreferences.resolve(
      game,
      multiplayer: multiplayer,
      stored: {...current.values, for (final key in keys) key: changes[key]},
    );
    for (final key in keys) {
      if (_deviceKeys.contains(key)) {
        device[key] = next.values[key];
      } else {
        shared[key] = next.values[key];
        overrides.remove(key);
      }
    }
    if (keys.any(_deviceKeys.contains)) {
      await _storage.setString(_device, jsonEncode(device));
    }
    if (keys.any((key) => !_deviceKeys.contains(key))) {
      await _storage.setString(
        _game(game),
        jsonEncode({
          'shared': shared,
          if (overrides.isNotEmpty) 'multiplayer': overrides,
        }),
      );
    }
    for (final key in keys) {
      baseline?[key] = next.values[key];
    }
    return next;
  }
}
