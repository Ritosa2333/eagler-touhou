import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/presentation/game_settings_controller.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/shared/domain/game.dart';

class _Store extends GamePreferenceStore {
  _Store(super.storage);

  bool failNextSave = false;
  final saved = <String>[];

  @override
  Future<GamePreferences> save(
    Game game,
    String name,
    Object value, {
    required bool multiplayer,
  }) {
    if (failNextSave) {
      failNextSave = false;
      throw Exception('storage unavailable');
    }
    saved.add(name);
    return super.save(game, name, value, multiplayer: multiplayer);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const game = Game(
    id: 'th06',
    number: '6',
    title: 'th06',
    subtitle: '',
    category: BookCategory.windows,
    nameOrder: 0,
    multiplayer: false,
  );

  late _Store store;
  late GameSettingsController controller;

  setUp(() {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    store = _Store(KeyValueStore());
    controller = GameSettingsController(
      game: game,
      multiplayer: false,
      store: store,
    );
  });

  tearDown(() => controller.dispose());

  test('Native launch profiles match each registered runtime', () {
    final catalog = jsonDecode(
      File('../common/android/assets/android-runtimes.json').readAsStringSync(),
    ) as Map<String, dynamic>;
    final runtimes = (catalog['runtimes'] as Map).values;
    final games =
        jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
    for (final row in games) {
      final game = Game.fromJson(row as Map<String, dynamic>);
      expect(
        game.settings.nativeLaunch.isNotEmpty,
        runtimes.any((entry) => entry['game'] == game.id),
        reason: game.id,
      );
      for (final multiplayer in [false, true]) {
        final matching = runtimes.where(
          (entry) =>
              entry['game'] == game.id &&
              entry['room'] != (multiplayer ? 'none' : 'required'),
        );
        expect(matching.length, lessThanOrEqualTo(1));
        final launch = matching.firstOrNull?['launch'] as Map?;
        expect(
          game.settings.runtime(multiplayer)?.flags,
          launch?.entries
              .where((e) => e.value == true)
              .map((e) => e.key)
              .toSet(),
          reason: '${game.id} multiplayer=$multiplayer',
        );
        expect(
          GameToggle.vsyncEnabled.available(game, multiplayer: multiplayer),
          matching.any((entry) => entry['launch']['vsync'] == true),
          reason: '${game.id} multiplayer=$multiplayer',
        );
      }
    }
  });

  test('Music modes follow the installed runtime capabilities', () async {
    final games = await Game.load();
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    String resolveMusic(String id, bool multiplayer) =>
        GamePreferences.resolve(
              games.singleWhere((game) => game.id == id),
              multiplayer: multiplayer,
              stored: {'music': 'ogg-full'},
            ).values['music']
            as String;
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    expect(resolveMusic('th08', false), 'ogg-full');
    for (final multiplayer in [true, false]) {
      expect(resolveMusic('th09', multiplayer), 'ogg-stream');
      expect(resolveMusic('th10', multiplayer), 'ogg-full');
    }
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect(resolveMusic('th09', false), 'ogg-stream');
  });

  test(
    'Old mode differences survive unrelated edits and merge on explicit save',
    () async {
      final title = (await Game.load()).singleWhere((g) => g.id == 'th10');
      final storage = KeyValueStore();
      await storage.setString(
        'game-options.v1.th10.singleplayer',
        '{"bgmVolume":21,"alwaysHitbox":true,"thpracEnabled":false}',
      );
      await storage.setString(
        'game-options.v1.th10.multiplayer',
        '{"bgmVolume":63,"multiplayerLocalPlayerVisibility":true}',
      );
      Future<Map<String, Object>> read(bool mp) async =>
          (await store.load(title, multiplayer: mp)).values;
      expect((await read(false))['bgmVolume'], 21);
      final mp = await read(true);
      expect(mp['bgmVolume'], 63);
      expect(mp['alwaysHitbox'], true);
      expect(mp.containsKey('thpracEnabled'), false);
      await Future.wait([
        store.save(title, 'sfxVolume', 45, multiplayer: true),
        store.save(title, 'alwaysHitbox', false, multiplayer: false),
      ]);
      expect((await read(false))['sfxVolume'], 45);
      expect((await read(true))['alwaysHitbox'], false);
      expect((await read(true))['bgmVolume'], 63);
      await store.save(title, 'bgmVolume', 86, multiplayer: true);
      final fresh = GamePreferenceStore(storage);
      for (final mode in [true, false]) {
        final result = await fresh.load(title, multiplayer: mode);
        expect(result.values['bgmVolume'], 86);
        expect(
          result.values['multiplayerLocalPlayerVisibility'],
          mode ? true : null,
        );
      }
    },
  );

  test(
    'A late game receipt only changes fields the launcher has not edited',
    () async {
      final baseline = <String, Object?>{'bgmVolume': 100, 'sfxVolume': 100};
      final edit = store.save(game, 'bgmVolume', 49, multiplayer: true);
      final receipt = store.applyVolumes(
        game,
        {'bgmVolume': 12, 'sfxVolume': 31},
        baseline,
        multiplayer: false,
      );
      await edit;
      await receipt;
      final saved = await store.load(game, multiplayer: false);
      expect(saved.values['bgmVolume'], 49);
      expect(saved.values['sfxVolume'], 31);
      expect(baseline, {'bgmVolume': 100, 'sfxVolume': 31});
    },
  );

  test('Device presentation follows the platform across titles', () async {
    final games = await Game.load();
    final th10 = games.singleWhere((g) => g.id == 'th10');
    final th11 = games.singleWhere((g) => g.id == 'th11');
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect(
      (await store.load(
        th10,
        multiplayer: false,
      )).enabled(GameToggle.vsyncEnabled),
      false,
    );
    await store.save(th10, 'frameLimit60Enabled', false, multiplayer: true);
    expect(
      (await store.load(
        th11,
        multiplayer: false,
      )).enabled(GameToggle.frameLimit60Enabled),
      false,
    );
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    final linux = await store.load(th11, multiplayer: false);
    expect(linux.enabled(GameToggle.vsyncEnabled), true);
    expect(linux.enabled(GameToggle.frameLimit60Enabled), true);
  });

  test('Android VSync defaults on and keeps a saved false value', () async {
    const th10 = Game(
      id: 'th10',
      number: '10',
      title: 'th10',
      subtitle: '',
      category: BookCategory.windows,
      nameOrder: 0,
      multiplayer: false,
      settings: GameSettingsCatalog(
        highRefresh: true,
        nativeLaunch: {
          'single': NativeLaunchProfile(
            product: 'th10',
            target: 'th10',
            flags: {'vsync'},
          ),
        },
      ),
    );
    const vsync = GameToggle.vsyncEnabled;
    final legacy = GamePreferences.resolve(
      th10,
      multiplayer: false,
      stored: {'frameLimit60Enabled': true},
    );
    expect(legacy.enabled(vsync), isTrue);
    await store.save(th10, vsync.name, false, multiplayer: false);

    final reopened = await GamePreferenceStore(KeyValueStore())
        .load(th10, multiplayer: false);
    expect(reopened.enabled(vsync), isFalse);
    expect(reopened.enabled(GameToggle.frameLimit60Enabled), isTrue);
    expect(vsync.available(game, multiplayer: false), isFalse);
    expect(vsync.available(th10, multiplayer: true), isFalse);
  });

  test(
    'save stores the value, publishes it and clears the saving flag',
    () async {
      final settings = await controller.initial;
      final name = GameToggle.pixelPerfectEnabled.name;
      final flags = <bool>[];
      controller.addListener(() => flags.add(controller.saving));

      final ok = await controller.save(settings, name, true);

      expect(ok, isTrue);
      expect(store.saved, [name]);
      expect(
        controller.updated?.enabled(GameToggle.pixelPerfectEnabled),
        isTrue,
      );
      expect(controller.saving, isFalse);
      expect(flags.first, isTrue);
      expect(flags.last, isFalse);
    },
  );

  test('saving an unchanged value does nothing', () async {
    final settings = await controller.initial;
    final name = GameToggle.pixelPerfectEnabled.name;

    expect(
      await controller.save(settings, name, settings.values[name]!),
      isTrue,
    );

    expect(store.saved, isEmpty);
    expect(controller.updated, isNull);
  });

  test(
    'a storage failure is reported and leaves the previous settings',
    () async {
      final settings = await controller.initial;
      final name = GameToggle.pixelPerfectEnabled.name;
      store.failNextSave = true;

      final ok = await controller.save(settings, name, true);

      expect(ok, isFalse);
      expect(controller.updated, isNull);
      expect(controller.saving, isFalse);

      expect(await controller.save(settings, name, true), isTrue);
      expect(controller.updated, isNotNull);
    },
  );

  test('reload requests the settings again and notifies', () async {
    final first = controller.initial;
    var notified = 0;
    controller.addListener(() => notified++);

    controller.reload();

    expect(identical(first, controller.initial), isFalse);
    expect(notified, 1);
    await controller.initial;
  });

  test('a save finishing after dispose is ignored', () async {
    final settings = await controller.initial;
    final pending = controller.save(
      settings,
      GameToggle.pixelPerfectEnabled.name,
      true,
    );
    controller.dispose();

    expect(await pending, isTrue);
    expect(controller.updated, isNull);

    controller = GameSettingsController(
      game: game,
      multiplayer: false,
      store: store,
    );
  });
}
