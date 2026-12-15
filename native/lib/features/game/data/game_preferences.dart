import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/game/data/external_midi.dart';
import 'package:touhouonline/features/game/data/gamepad_preferences.dart';
import 'package:touhouonline/features/game/data/keyboard_layouts.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/game_setting_scope.dart';

enum GameToggle {
  frameLimit60Enabled(true),
  adaptivePacing(true),
  fullFrontBuffer(false),
  refreshRateCompatibility(false),
  vsyncEnabled(true),
  playerFrontBuffer(true),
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
    refreshRateCompatibility => defaultTargetPlatform == TargetPlatform.android,
    frameLimit60Enabled =>
      game.settings.highRefresh &&
          (defaultTargetPlatform == TargetPlatform.android ||
              (game.settings.runtime(multiplayer)?.flags.contains('limit60') ??
                  true)),
    adaptivePacing || fullFrontBuffer || playerFrontBuffer =>
      defaultTargetPlatform == TargetPlatform.android &&
          game.settings
                  .runtime(multiplayer)
                  ?.flags
                  .contains(this == fullFrontBuffer ? 'inputLatency' : name) ==
              true,
    pixelPerfectEnabled =>
      game.settings.runtime(multiplayer)?.flags.contains('pixelPerfect') ??
          true,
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
    touchEnabled || magnifierEnabled =>
      defaultTargetPlatform == TargetPlatform.android ||
          game.settings.runtime(multiplayer)?.flags.contains('desktopTouch') !=
              false,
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
  GamePreferences._(this.values, {this.useGlobalSettings = true});

  static const scopeKey = GameSettingScope.selector;
  static const volumes = {'bgmVolume', 'sfxVolume'};
  final bool useGlobalSettings;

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
    if (flags == null ||
        flags.contains('oggFull') ||
        flags.contains('fullMusic')) {
      return settings.music;
    }
    return settings.music.where((mode) => mode != 'ogg-full').toList();
  }

  factory GamePreferences.resolve(
    Game game, {
    required bool multiplayer,
    Map<String, dynamic> stored = const {},
    bool useGlobalSettings = true,
    bool touchByDefault = false,
  }) {
    final capabilities = game.settings;
    final latency = GameToggle.fullFrontBuffer.available(
      game,
      multiplayer: multiplayer,
    );
    final switches = <String, Object>{
      for (final toggle in GameToggle.values)
        if (toggle.available(game, multiplayer: multiplayer) &&
            !(latency && toggle == GameToggle.vsyncEnabled))
          toggle.name: stored[toggle.name] is bool
              ? stored[toggle.name] as bool
              : switch (toggle) {
                  GameToggle.frameLimit60Enabled => !latency,
                  // Migrate the former three-way choice. A VSync preference
                  // from another game is independent of high-refresh pacing.
                  GameToggle.adaptivePacing =>
                    stored['inputLatency'] != 'stable',
                  GameToggle.fullFrontBuffer =>
                    stored['inputLatency'] == 'front',
                  GameToggle.vsyncEnabled =>
                    defaultTargetPlatform != TargetPlatform.windows,
                  GameToggle.thpracEnabled => true,
                  GameToggle.touchEnabled => touchByDefault,
                  _ => toggle.defaultValue,
                },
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
        if (!useGlobalSettings)
          'quickChatVolume': _volume(stored['quickChatVolume']),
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
      useGlobalSettings: useGlobalSettings,
    );
  }

  final Map<String, Object> values;

  bool get _adaptive =>
      enabled(GameToggle.adaptivePacing) &&
      !enabled(GameToggle.frameLimit60Enabled);

  GamePreferences forLaunch({required bool externalMidiEnabled}) =>
      (values.containsKey(GameToggle.adaptivePacing.name) ||
          values.containsKey('externalMidiDeviceId') ||
          values.containsKey('quickChatVolume'))
      ? GamePreferences._(
          Map.unmodifiable({
            for (final item in values.entries)
              if (item.key != 'quickChatVolume' &&
                  item.key != GameToggle.fullFrontBuffer.name &&
                  item.key != GameToggle.adaptivePacing.name &&
                  !(enabled(GameToggle.fullFrontBuffer) &&
                      item.key == GameToggle.playerFrontBuffer.name))
                item.key: item.value,
            if (values.containsKey(GameToggle.fullFrontBuffer.name))
              'inputLatency': enabled(GameToggle.fullFrontBuffer)
                  ? 'front'
                  : _adaptive
                  ? 'adaptive'
                  : 'stable'
            else if (values.containsKey(GameToggle.adaptivePacing.name))
              'adaptivePacing': _adaptive,
            if (values.containsKey('externalMidiDeviceId'))
              'externalMidiEnabled':
                  externalMidiEnabled && values['music'] == 'midi',
          }),
          useGlobalSettings: useGlobalSettings,
        )
      : this;

  Map<String, Object>? get th05Display =>
      values[th05DisplayKey] as Map<String, Object>?;

  bool enabled(GameToggle toggle) => values[toggle.name] as bool? ?? false;

  static int _volume(Object? value) =>
      value is num && value.isFinite ? value.round().clamp(0, 100) : 100;
}

class GamePreferenceStore {
  GamePreferenceStore(
    this._storage, {
    ExternalMidi? midi,
    this.touchByDefault = false,
  }) : midi = midi ?? ExternalMidi(),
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
  final bool touchByDefault;
  Future<void>? _tail;

  // Both modes may update one record. Serialize the read/modify/write, including
  // late receipts from a game that was already running when the user edited it.
  Future<T> _run<T>(Future<T> Function() action) {
    final queued = _tail;
    final result = queued == null
        ? Future.sync(action)
        : queued.then((_) => action());
    final tail = result.then<void>((_) {}, onError: (Object _) {});
    _tail = tail;
    tail.then((_) {
      if (identical(_tail, tail)) _tail = null;
    });
    return result;
  }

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
      for (final key in GamePreferences.volumes)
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
    final scope = GameSettingScope(_storage, game.id);
    final record = await scope.record();
    var useGlobal = record[GamePreferences.scopeKey] != false;
    final requested = changes[GamePreferences.scopeKey];
    if (requested is bool && requested != useGlobal) {
      await scope.select(record, requested);
      useGlobal = requested;
    }
    final shared = useGlobal
        ? await scope.read(GameSettingScope.global)
        : GameSettingScope.fields(record['shared']);
    final overrides = useGlobal
        ? <String, dynamic>{}
        : GameSettingScope.fields(record['multiplayer']);
    // The compositor workaround is shared even by games with private profiles.
    final compatibility = GameToggle.refreshRateCompatibility.name;
    final android = defaultTargetPlatform == TargetPlatform.android;
    final globalDevice = useGlobal || android
        ? await scope.read(GameSettingScope.device)
        : <String, dynamic>{};
    final device = useGlobal ? globalDevice : shared;
    String field(String key) {
      if (!GameSettingScope.deviceKeys.contains(key)) return key;
      return useGlobal
          ? scope.deviceField(key)
          : GameSettingScope.platformField(key);
    }

    GamePreferences resolve() => GamePreferences.resolve(
      game,
      multiplayer: multiplayer,
      useGlobalSettings: useGlobal,
      touchByDefault: touchByDefault,
      stored: {
        ...shared,
        if (multiplayer) ...overrides,
        for (final key in GameSettingScope.deviceKeys)
          key:
              (multiplayer ? overrides[field(key)] : null) ??
              device[field(key)] ??
              // Before per-game scales, the device had one shared value.
              (useGlobal && key == 'renderScale' ? device[key] : null),
        if (android) compatibility: globalDevice[compatibility],
      },
    );
    final current = resolve();
    // Ignore receipts sent to the previous profile, even at identical volumes.
    if (baseline != null &&
        baseline.containsKey(GamePreferences.scopeKey) &&
        baseline[GamePreferences.scopeKey] != useGlobal) {
      return current;
    }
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
      useGlobalSettings: useGlobal,
      touchByDefault: touchByDefault,
      stored: {...current.values, for (final key in keys) key: changes[key]},
    );
    if (keys.remove(compatibility)) {
      globalDevice[compatibility] = next.values[compatibility];
      await _storage.setString(
        GameSettingScope.device,
        jsonEncode(globalDevice),
      );
      if (keys.isEmpty) return resolve();
    }
    for (final key in keys) {
      final target = GameSettingScope.deviceKeys.contains(key)
          ? device
          : shared;
      target[field(key)] = next.values[key];
      overrides.remove(field(key));
    }
    if (!useGlobal) {
      await scope.write(record);
    } else {
      if (keys.any(GameSettingScope.deviceKeys.contains)) {
        await _storage.setString(GameSettingScope.device, jsonEncode(device));
      }
      if (keys.any((key) => !GameSettingScope.deviceKeys.contains(key))) {
        await _storage.setString(GameSettingScope.global, jsonEncode(shared));
      }
    }
    for (final key in keys) {
      baseline?[key] = next.values[key];
    }
    return resolve();
  }
}
