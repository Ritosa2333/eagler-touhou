import 'dart:convert';

import 'package:flutter/services.dart';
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

  test('Android VSync defaults on and keeps a saved false value', () async {
    final catalog = jsonDecode(
      await rootBundle.loadString('assets/game_catalog.json'),
    ) as List<dynamic>;
    const vsync = GameToggle.vsyncEnabled;
    for (final id in ['th10', 'th11', 'th12', 'th15']) {
      final entry = Game.fromJson(
        catalog.cast<Map<String, dynamic>>().firstWhere(
          (row) => row['id'] == id,
        ),
      );
      final legacy = GamePreferences.resolve(
        entry,
        multiplayer: false,
        stored: {'frameLimit60Enabled': true},
      );
      expect(legacy.enabled(vsync), isTrue, reason: id);
      await store.save(entry, vsync.name, false, multiplayer: false);
      final reopened = await GamePreferenceStore(KeyValueStore())
          .load(entry, multiplayer: false);
      expect(reopened.enabled(vsync), isFalse, reason: id);
      expect(reopened.enabled(GameToggle.frameLimit60Enabled), isTrue);
      expect(vsync.available(entry, multiplayer: true), isFalse);
    }
    expect(vsync.available(game, multiplayer: false), isFalse);
  });

  test('native touch defaults on and th15 starts at 2x resolution', () async {
    final catalog = jsonDecode(
      await rootBundle.loadString('assets/game_catalog.json'),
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
