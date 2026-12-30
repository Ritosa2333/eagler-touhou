part of 'game_preferences.dart';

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

  // Settings can stay open while a game exits or the next launch recovers a
  // receipt. Let each page read its own profile after the write succeeds.
  final _volumeRevision = ValueNotifier(0);
  Listenable get volumeReceipts => _volumeRevision;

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

  Future<int?> roomLoadout(Game game) =>
      _run(() => _storage.getInt('room.${game.multiplayerProduct}.loadout'));

  Future<void> saveRoomLoadout(Game game, int index) => _run(
    () => _storage.setInt('room.${game.multiplayerProduct}.loadout', index),
  );

  Future<GamePreferences> load(Game game, {required bool multiplayer}) =>
      _run(() => _update(game, multiplayer, const {}));

  /// An editor may still display a profile that another launcher deselected.
  /// Return the actual profile without applying that edit if its scope changed.
  Future<GamePreferences> save(
    Game game,
    String name,
    Object value, {
    required bool multiplayer,
    bool? expectedGlobal,
  }) => _run(
    () => _update(game, multiplayer, {
      name: value,
    }, expectedGlobal: expectedGlobal),
  );

  GameVolumeSession volumeSession(
    Game game, {
    required bool multiplayer,
    required bool global,
  }) {
    GamePreferences? observed;
    return GameVolumeSession(
      (changes, source, next) => _run(() async {
        final saved = await _update(
          game,
          multiplayer,
          changes,
          volume: (global: global, source: source, next: next),
          previous: observed,
        );
        observed = saved;
        return {
          for (final key in GamePreferences.volumes)
            key: saved.values[key] as int,
        };
      }),
    );
  }

  Future<GamePreferences> _update(
    Game game,
    bool multiplayer,
    Map<String, Object> changes, {
    bool? expectedGlobal,
    GamePreferences? previous,
    ({bool global, String? source, String? next})? volume,
  }) async {
    // The selector, profile version and volume owner can all change in a
    // second launcher, even when the effective volume returned to its old value.
    await _storage.refresh();
    final scope = GameSettingScope(_storage, game.id);
    final record = await scope.record();
    var useGlobal = record[GamePreferences.scopeKey] != false;
    final switched = expectedGlobal != null && expectedGlobal != useGlobal;
    final requested = changes[GamePreferences.scopeKey];
    if (!switched && requested is bool && requested != useGlobal) {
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
    if (switched) return current;

    // Another launcher may have confirmed both fields, leaving this receipt
    // nothing to write. Compare with this session, not the latest disk read.
    GamePreferences finish(GamePreferences result, {bool applied = false}) {
      if (volume == null) return result;
      final changed =
          previous != null &&
          (previous.useGlobalSettings != result.useGlobalSettings ||
              GamePreferences.volumes.any(
                (key) => previous.values[key] != result.values[key],
              ));
      if (applied || changed) _volumeRevision.value++;
      return result;
    }

    final pending = GameSettingScope.fields(
      shared[GameSettingScope.volumeOwner],
    );
    final profile = record[GameSettingScope.profileVersion] ?? 0;
    // Untagged recovery records from earlier installations remain readable.
    final owns =
        volume != null &&
        volume.global == useGlobal &&
        (pending.isEmpty
            ? volume.source == null && volume.next != null
            : volume.source != null &&
                  pending['run'] == volume.source &&
                  pending['title'] == game.id &&
                  pending['multiplayer'] == multiplayer &&
                  pending['profile'] == profile);
    if (volume != null && volume.global != useGlobal) return finish(current);
    final keys = changes.keys.where((key) {
      if (!current.values.containsKey(key)) return false;
      if (volume == null) return true;
      final value = changes[key];
      return owns &&
          GamePreferences.volumes.contains(key) &&
          value is int &&
          value >= 0 &&
          value <= 100 &&
          value != current.values[key] &&
          (pending.isEmpty || pending[key] == current.values[key]);
    }).toList();
    final begin = volume?.next;
    // A valid exit consumes its owner, including an exit with no changes.
    if (keys.isEmpty && begin == null && !owns) return finish(current);
    final next = GamePreferences.resolve(
      game,
      multiplayer: multiplayer,
      useGlobalSettings: useGlobal,
      touchByDefault: touchByDefault,
      stored: {...current.values, for (final key in keys) key: changes[key]},
    );
    if (begin != null) {
      shared[GameSettingScope.volumeOwner] = {
        'run': begin,
        'title': game.id,
        'multiplayer': multiplayer,
        'profile': profile,
        for (final key in GamePreferences.volumes) key: next.values[key],
      };
    } else if (volume != null) {
      shared.remove(GameSettingScope.volumeOwner);
    } else {
      // Commit the loss of ownership in the same write as the edit. Setting
      // 100 -> 49 -> 100 is still a confirmation, even after a restart.
      for (final key in keys.where(GamePreferences.volumes.contains)) {
        pending.remove(key);
      }
    }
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
      if (volume != null ||
          keys.any((key) => !GameSettingScope.deviceKeys.contains(key))) {
        await _storage.commitString(
          GameSettingScope.global,
          jsonEncode(shared),
        );
      }
    }
    return finish(resolve(), applied: keys.isNotEmpty);
  }
}
