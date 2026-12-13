import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' show Orientation;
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

  test(
    'render scale migrates once and is scoped to platform and title',
    () async {
      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      final title = (await Game.load()).singleWhere(
        (game) => game.id == 'th17',
      );
      final storage = KeyValueStore();
      await storage.setString(
        'game-options.v1.th17.singleplayer',
        '{"renderScale":1}',
      );
      Future<Object?> read(
        TargetPlatform platform, {
        bool multiplayer = false,
      }) async {
        debugDefaultTargetPlatformOverride = platform;
        final options = await GamePreferenceStore(storage)
            .load(title, multiplayer: multiplayer);
        return options.values['renderScale'];
      }

      expect(await read(TargetPlatform.windows), 1);
      expect(await read(TargetPlatform.android), 2);
      await store.save(title, 'renderScale', 1, multiplayer: true);
      expect(await read(TargetPlatform.android), 1);
      expect(await read(TargetPlatform.linux), 2);
      await store.save(title, 'sfxVolume', 23, multiplayer: false);
      expect(await read(TargetPlatform.windows, multiplayer: true), 1);
      expect(await read(TargetPlatform.android), 1);
      expect(
        (await store.load(game, multiplayer: false)).values,
        isNot(contains('renderScale')),
      );
    },
  );

  test(
    'global volumes, per-title snapshot, scope change and restore',
    () async {
      final games = await Game.load();
      final a = games.singleWhere((game) => game.id == 'th09');
      final b = games.singleWhere((game) => game.id == 'th10');
      Future<GamePreferences> read(Game title) =>
          GamePreferenceStore(KeyValueStore()).load(title, multiplayer: true);
      await store.save(a, 'bgmVolume', 45, multiplayer: false);
      expect((await read(b)).values['bgmVolume'], 45);
      final local = await store.save(
        b,
        GamePreferences.scopeKey,
        false,
        multiplayer: true,
      );
      expect(local.useGlobalSettings, isFalse);
      expect(local.values['bgmVolume'], 45);
      await store.save(a, 'sfxVolume', 80, multiplayer: true);
      await store.save(b, 'bgmVolume', 20, multiplayer: false);
      expect((await read(b)).values['sfxVolume'], 100);
      expect((await read(b)).values['bgmVolume'], 20);
      expect((await read(a)).values['bgmVolume'], 45);
      await store.save(b, GamePreferences.scopeKey, true, multiplayer: false);
      final restored = await read(b);
      expect(restored.useGlobalSettings, isTrue);
      expect(restored.values['sfxVolume'], 80);
      expect(restored.values['bgmVolume'], 45);
      await store.applyVolumes(
        b,
        {'bgmVolume': 3},
        {GamePreferences.scopeKey: false, 'bgmVolume': 45},
        multiplayer: false,
      );
      expect((await read(a)).values['bgmVolume'], 45);
      await store.applyVolumes(
        b,
        {'bgmVolume': 60},
        {GamePreferences.scopeKey: true, 'bgmVolume': 45},
        multiplayer: false,
      );
      expect((await read(a)).values['bgmVolume'], 60);
    },
  );

  test('One title switch isolates horizontal and vertical touch, keys, pad and voice', () async {
    final games = await Game.load();
    final a = games.singleWhere((g) => g.id == 'th09');
    final b = games.singleWhere((g) => g.id == 'th10');
    final storage = KeyValueStore();
    await storage.setInt('launcher.quick-chat-volume', 67);
    Future<GamePreferences> select(bool enabled) =>
        store.save(b, GamePreferences.scopeKey, enabled, multiplayer: true);
    await store.keyboard.save(a, (await store.keyboard.load(a)).select('wasd'));
    await store.gamepad.save(
      a.id,
      (await store.gamepad.load(a.id)).change(enabled: true, selected: 'pad0'),
    );
    final original = await store.touch.load(a.id);
    expect(original.sharedLayout, isTrue);
    expect((await store.touch.load('th075')).sharedLayout, isFalse);
    await store.touch.saveLayouts(a.id, {
      for (final item in original.templates.entries)
        item.key: item.value.defaultProfile.moveViewport(
          item.key == Orientation.landscape ? .2 : -.2,
        ),
    });
    await store.touch.setOption(a.id, 'touchSensitivity', 185);
    expect((await store.load(b, multiplayer: false)).useGlobalSettings, isTrue);
    expect((await select(false)).values['quickChatVolume'], 67);
    expect((await store.touch.load(b.id)).sharedLayout, isFalse);
    expect((await store.touch.loadOptions(b.id)).sensitivity, 185);
    expect(
      (await store.touch.load(b.id)).layouts[Orientation.portrait]!.viewportX,
      -.2,
    );
    expect((await store.keyboard.load(b)).selected, 'wasd');
    expect((await store.gamepad.load(b.id)).selected, 'pad0');
    await store.touch.setOption(b.id, 'touchSensitivity', 210);
    await store.touch.saveLayouts(b.id, {});
    await store.keyboard.save(
      b,
      (await store.keyboard.load(b)).select('arrows'),
    );
    await store.gamepad.save(
      b.id,
      (await store.gamepad.load(b.id)).change(selected: 'pad1'),
    );
    await store.save(b, 'quickChatVolume', 19, multiplayer: false);
    await store.save(b, 'frameLimit60Enabled', false, multiplayer: false);
    await store.save(a, 'touchEnabled', true, multiplayer: false);
    expect(
      (await store.load(a, multiplayer: false)).values['frameLimit60Enabled'],
      true,
    );
    expect((await store.touch.loadOptions(a.id)).sensitivity, 185);
    expect((await store.gamepad.load(a.id)).selected, 'pad0');
    expect((await select(true)).values['touchEnabled'], true);
    expect((await store.touch.load(b.id)).sharedLayout, isTrue);
    expect(
      (await store.touch.load(b.id)).layouts[Orientation.landscape]!.viewportX,
      .2,
    );
    await store.touch.setOption(a.id, 'touchSensitivity', 125);
    await select(false);
    final reopened = GamePreferenceStore(KeyValueStore());
    final settings = await reopened.load(b, multiplayer: false);
    expect(settings.useGlobalSettings, isFalse);
    expect(settings.values['quickChatVolume'], 19);
    expect(
      settings.forLaunch(externalMidiEnabled: false).values,
      isNot(contains('quickChatVolume')),
    );
    expect(settings.values['touchEnabled'], false);
    expect((await reopened.touch.load(b.id)).layouts, isEmpty);
    expect((await reopened.touch.loadOptions(b.id)).sensitivity, 210);
    expect((await reopened.touch.loadOptions(a.id)).sensitivity, 125);
    expect((await reopened.keyboard.load(b)).selected, 'arrows');
    expect((await reopened.gamepad.load(b.id)).selected, 'pad1');
    expect((await reopened.keyboard.load(a)).selected, 'wasd');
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

  test(
    'refresh compatibility is opt-in and shared across Android profiles',
    () async {
      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final games = await Game.load();
      final a = games.singleWhere((g) => g.id == 'th10');
      final b = games.singleWhere((g) => g.id == 'th11');
      const option = GameToggle.refreshRateCompatibility;
      expect(
        (await store.load(a, multiplayer: false)).enabled(option),
        isFalse,
      );
      await store.save(b, GamePreferences.scopeKey, false, multiplayer: false);
      await store.save(a, option.name, true, multiplayer: false);
      final fresh = GamePreferenceStore(KeyValueStore());
      for (final multi in [true, false]) {
        final prefs = await fresh.load(b, multiplayer: multi);
        expect(prefs.useGlobalSettings, isFalse);
        expect(
          prefs.forLaunch(externalMidiEnabled: false).enabled(option),
          isTrue,
        );
      }
      await fresh.save(b, option.name, false, multiplayer: true);
      expect(
        (await store.load(a, multiplayer: false)).enabled(option),
        isFalse,
      );
      debugDefaultTargetPlatformOverride = TargetPlatform.windows;
      expect(
        (await store.load(a, multiplayer: false)).values,
        isNot(contains(option.name)),
      );
    },
  );

  test('Android th10 ignores legacy player front buffer settings', () async {
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final games = await Game.load();
    final title = games.singleWhere((g) => g.id == 'th10');
    const player = GameToggle.playerFrontBuffer;
    const vsync = GameToggle.vsyncEnabled;
    Future<GamePreferences> read() => store.load(title, multiplayer: false);
    const limit = GameToggle.frameLimit60Enabled;
    final defaults = (await read()).forLaunch(externalMidiEnabled: false);
    expect(defaults.values['inputLatency'], 'adaptive');
    expect(defaults.enabled(limit), isFalse);
    expect(defaults.values, isNot(contains(player.name)));
    expect(defaults.values, isNot(contains(vsync.name)));
    for (final other in [
      await store.load(title, multiplayer: true),
      await store.load(
        games.singleWhere((g) => g.id == 'th11'),
        multiplayer: false,
      ),
    ]) {
      expect(other.enabled(limit), isTrue);
      expect(other.values, contains(vsync.name));
      expect(other.values, isNot(contains('inputLatency')));
      expect(other.values, isNot(contains(player.name)));
    }
    await store.save(title, limit.name, true, multiplayer: false);
    await store.save(title, 'inputLatency', 'stable', multiplayer: false);
    final saved = (await read()).forLaunch(externalMidiEnabled: false);
    expect(saved.enabled(limit), isTrue);
    expect(saved.values['inputLatency'], 'stable');
    for (final mode in ['adaptive', 'stable', 'front']) {
      final settings = GamePreferences.resolve(
        title,
        multiplayer: false,
        stored: {'inputLatency': mode, player.name: true},
      );
      expect(settings.values['inputLatency'], mode);
      expect(settings.values, isNot(contains(player.name)));
      expect(
        settings.forLaunch(externalMidiEnabled: false).values,
        isNot(contains(player.name)),
      );
    }
    expect(
      GamePreferences.resolve(
        title,
        multiplayer: false,
        stored: {vsync.name: true},
      ).values['inputLatency'],
      'stable',
    );
    expect(
      GamePreferences.resolve(
        title,
        multiplayer: false,
        stored: {vsync.name: false},
      ).values['inputLatency'],
      'adaptive',
    );
    expect(
      GamePreferences.resolve(
        title,
        multiplayer: false,
        stored: {'inputLatency': 'invalid', vsync.name: false},
      ).values['inputLatency'],
      'stable',
    );
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    final desktop = await read();
    expect(desktop.values, isNot(contains('inputLatency')));
    expect(desktop.values, isNot(contains(player.name)));
    expect(desktop.enabled(vsync), isFalse);
    expect(desktop.enabled(limit), isTrue);
  });

  test('native touch defaults on and th15 starts at 2x resolution', () async {
    final catalog = jsonDecode(
      await File('assets/game_catalog.json').readAsString(),
    ) as List<dynamic>;
    final th15 = Game.fromJson(
      catalog.cast<Map<String, dynamic>>().firstWhere(
        (row) => row['id'] == 'th15',
      ),
    );
    final storage = KeyValueStore();
    final native = GamePreferenceStore(storage, touchByDefault: true);
    final initial = await native.load(th15, multiplayer: false);
    expect(initial.enabled(GameToggle.touchEnabled), isTrue);
    expect(initial.values['renderScale'], 2);

    await native.save(
      th15,
      GameToggle.touchEnabled.name,
      false,
      multiplayer: false,
    );
    await native.save(th15, 'renderScale', 1, multiplayer: false);
    final restored = await GamePreferenceStore(
      storage,
      touchByDefault: true,
    ).load(th15, multiplayer: false);
    expect(restored.enabled(GameToggle.touchEnabled), isFalse);
    expect(restored.values['renderScale'], 1);
  });

  test('Native display settings follow the device and the selected game', () async {
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    final games = await Game.load();
    final first = games.singleWhere((game) => game.id == 'th12');
    final second = games.singleWhere((game) => game.id == 'th15');
    final storage = KeyValueStore();
    final store = GamePreferenceStore(storage);
    Future<GamePreferences> read(Game game) => store.load(game, multiplayer: false);
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect((await read(first)).values, contains('frameLimit60Enabled'));
    expect((await read(second)).values, isNot(contains('frameLimit60Enabled')));
    expect((await read(first)).values, isNot(contains('pixelPerfectEnabled')));
    await store.save(first, 'renderScale', 2, multiplayer: false);
    await store.save(second, 'renderScale', 1, multiplayer: false);
    expect((await read(first)).values['renderScale'], 2);
    expect((await read(second)).values['renderScale'], 1);
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    expect((await read(second)).values, contains('frameLimit60Enabled'));
    expect((await read(first)).values['renderScale'], 1);
    expect((await read(second)).values['renderScale'], 2);
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    await storage.setString('game-options.v2.device.linux', '{"renderScale":2}');
    expect((await read(first)).values['renderScale'], 2);
    await store.save(second, 'renderScale', 1, multiplayer: false);
    expect((await read(first)).values['renderScale'], 2);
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
