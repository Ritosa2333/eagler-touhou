import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';

/// Only games with compatible controls use the same global layouts.
enum GameInputProfile {
  keyboard,
  gamepad,
  layout,
  touch,
  localDuel;

  String globalKey(String game) => switch (this) {
    keyboard => 'keyboard-layouts.v1.${keyboardFamily(game)}',
    gamepad => 'gamepad-mapping.v1.${game == 'th19' ? 'th19' : 'general'}',
    layout =>
      'touch-layout.v1.${const {'th01', 'th075'}.contains(game) ? game : 'shared'}',
    touch => 'touch-options.v1.${game == 'th01' ? game : 'shared'}',
    localDuel => 'th09-local-input.v1',
  };

  static String keyboardFamily(String game) =>
      const {'th075', 'th19'}.contains(game) ? game : 'general';

  String _privateKey(String game) => '${globalKey(game)}.local.$game';

  Future<String> key(KeyValueStore storage, String game) async {
    final record = await GameSettingScope(storage, game).record();
    return record[GameSettingScope.selector] == false
        ? _privateKey(game)
        : globalKey(game);
  }
}

class GameSettingScope {
  GameSettingScope(this._storage, this.game);
  final KeyValueStore _storage;
  final String game;
  String get _key => 'game-options.v2.$game';
  static const selector = 'useGlobalSettings';
  static const global = 'game-options.v2.global';
  static const volumeOwner = 'volumeOwner';
  static const profileVersion = 'profileVersion';
  static const deviceKeys = {
    'vsyncEnabled',
    'inputLatency',
    'adaptivePacing',
    'fullFrontBuffer',
    'playerFrontBuffer',
    'frameLimit60Enabled',
    'renderScale',
  };
  static String get device =>
      'game-options.v2.device.${defaultTargetPlatform.name}';
  String deviceField(String name) =>
      name == 'renderScale' ? '$name.$game' : name;

  static String platformField(String name) =>
      '$name.${defaultTargetPlatform.name}';

  Future<void> write(Map<String, dynamic> data) =>
      _storage.commitString(_key, jsonEncode(data));

  // Publish the selector last so a failed copy never activates a partial profile.
  Future<void> _snapshotInputs(Map<String, dynamic> shared) async {
    shared['quickChatVolume'] =
        await _storage.getInt(quickChatVolumeKey) ?? 100;
    for (final input in GameInputProfile.values) {
      if (input == GameInputProfile.localDuel && game != 'th09') continue;
      final value = await _storage.getString(input.globalKey(game));
      final target = input._privateKey(game);
      if (value == null) {
        await _storage.remove(target);
      } else {
        await _storage.setString(target, value);
      }
    }
  }

  Future<void> select(Map<String, dynamic> data, bool useGlobal) async {
    if (!useGlobal && !data.containsKey('shared')) {
      final shared = await read(global)
        ..remove(volumeOwner);
      final currentDevice = await read(device);
      for (final key in deviceKeys) {
        final value = currentDevice[deviceField(key)] ?? currentDevice[key];
        if (value != null) shared[platformField(key)] = value;
      }
      await _snapshotInputs(shared);
      data['shared'] = shared;
    }
    data[profileVersion] =
        (data[profileVersion] is int ? data[profileVersion] as int : 0) + 1;
    data[selector] = useGlobal;
    await write(data);
  }

  Future<Map<String, dynamic>> read(String key) async {
    final raw = await _storage.getString(key);
    if (raw != null) {
      try {
        final data = jsonDecode(raw);
        if (data is Map<String, dynamic>) return data;
      } on FormatException {
        // A damaged record must not block the settings page.
      }
    }
    return {};
  }

  Future<Map<String, dynamic>> record() async {
    final data = await read(_key);
    if (data[selector] is bool) return data;
    if (data.isEmpty) {
      final legacy = 'game-options.v1.$game';
      final single = await read('$legacy.singleplayer');
      final multi = await read('$legacy.multiplayer');
      if (single.isEmpty && multi.isEmpty) return {};
      data['shared'] = {...multi, ...single};
      // Keep old mode conflicts until the user edits that particular field.
      data['multiplayer'] = <String, dynamic>{
        for (final field in multi.entries)
          if (single.containsKey(field.key) && single[field.key] != field.value)
            field.key: field.value,
      };
    }
    final shared = fields(data['shared']);
    final overrides = fields(data['multiplayer']);
    if (shared.isEmpty && overrides.isEmpty) return {};
    final previousDevice = await read(device);
    for (final key in deviceKeys) {
      final platform = platformField(key);
      if (shared.containsKey(key)) shared[platform] = shared.remove(key);
      if (overrides.containsKey(key)) {
        overrides[platform] = overrides.remove(key);
      }
      if (key != 'renderScale' && previousDevice.containsKey(key)) {
        shared[platform] = previousDevice[key];
        overrides.remove(platform);
      }
    }
    await _snapshotInputs(shared);
    data['shared'] = shared;
    data[selector] = false;
    await write(data);
    return data;
  }

  static Map<String, dynamic> fields(Object? value) =>
      value is Map<String, dynamic> ? value : {};
}
