import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/shared/domain/game.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final catalog =
      jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
  final original = catalog.singleWhere((row) => row['id'] == 'th11') as Map;
  final data = utf8.encode('archive fixture');
  Game title({Map? profiles}) => Game.fromJson({
    ...original.cast<String, dynamic>(),
    'settings': {
      ...original['settings'] as Map<String, dynamic>,
      'nativeLaunch': profiles,
    },
    'data': {
      'name': 'th11.dat',
      'bytes': data.length,
      'sha256': sha256.convert(data).toString(),
    },
  });
  final generation = 'ac' * 32;
  late Directory root;
  late DesktopGameSession desktop;
  late GameLaunchService service;
  late GameResources resources;
  late File marker;

  setUp(() async {
    debugDefaultTargetPlatformOverride = Platform.isWindows
        ? TargetPlatform.windows
        : TargetPlatform.linux;
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    root = await Directory.systemTemp.createTemp('desktop-only-');
    addTearDown(() async {
      debugDefaultTargetPlatformOverride = null;
      await root.delete(recursive: true);
    });
    desktop = DesktopGameSession(root: root);
    marker = File('${root.path}/started');
    resources = GameResources(appDirectory: () async => root);
    service = GameLaunchService(
      NativeGameRuntime(desktop: desktop),
      GamePreferenceStore(KeyValueStore()),
      resources,
      GameUserFiles(appDirectory: () async => root),
    );
  });

  Future<bool> import(Game game) async {
    await resources.importData(game, (
      name: game.data!.name,
      length: () async => data.length,
      read: () => Stream.value(data),
    ), progress: (_) {});
    return true;
  }

  Future<File> install(
    String product,
    String executable, {
    bool room = false,
    bool holdOutput = false,
  }) async {
    final folder = Directory('${root.path}/native-runtime/$product');
    final path = 'bin/$executable${Platform.isWindows ? '.exe' : ''}';
    final entry = File('${folder.path}/$path');
    await entry.create(recursive: true);
    await entry.writeAsString(
      "#!/bin/sh\necho '$product' >> '${marker.path}'\n"
      'if [ "\$1" = "--room-generation" ]; then echo $generation; fi\n'
      '${holdOutput ? 'sleep 7 &' : ''}\n',
    );
    if (!Platform.isWindows) {
      expect((await Process.run('chmod', ['+x', entry.path])).exitCode, 0);
    }
    final target = Abi.current().toString().replaceAll('_', '-');
    final file = {
      'bytes': await entry.length(),
      'sha256': sha256.convert(await entry.readAsBytes()).toString(),
    };
    final variant = {'target': target, 'entry': path};
    final kind = room ? 'runtime' : 'build';
    return File('${folder.path}/native-$kind.json').writeAsString(
      jsonEncode({
        'schema': 'eagler-touhou/native-$kind/1',
        'product': product,
        if (room) ...{
          'generation': generation,
          'variants': [
            {
              ...variant,
              'files': [
                {'path': path, ...file},
              ],
            },
          ],
        } else ...{
          ...variant,
          ...file,
        },
      }),
    );
  }

  test(
    'the shared entry in a solo release needs its verified product',
    () async {
      final row = catalog.singleWhere((row) => row['id'] == 'th09') as Map;
      final settings = row['settings'] as Map;
      final single = settings['nativeLaunch']['single'] as Map;
      Game release({bool rooms = false, Map? profile}) => Game.fromJson({
        ...row.cast<String, dynamic>(),
        'multiplayer': rooms,
        'multiplayerRules': null,
        'settings': {
          ...settings.cast<String, dynamic>(),
          'nativeLaunch': {'single': (profile ?? single).cast<String, dynamic>()},
        },
      });
      final game = release();
      final receipt = await install('th09mp', 'th09', room: true);
      final runtime = await desktop.installed(game, multiplayer: false);
      expect(runtime?.generation, generation);
      expect(await desktop.installed(game, multiplayer: true), isNull);
      expect(
        await desktop.installed(release(rooms: true), multiplayer: false),
        isNull,
      );
      await receipt.delete();
      expect(await desktop.installed(game, multiplayer: false), isNull);
      for (final (product, target) in [
        ('th09mp', 'th09-mp'),
        ('th10mp', 'th09'),
      ]) {
        await install(product, target);
        final wrong = release(
          profile: {...single, 'product': product, 'target': target},
        );
        expect(await desktop.installed(wrong, multiplayer: false), isNull);
      }
      expect(await marker.exists(), isFalse);
    },
    skip: !Platform.isLinux && !Platform.isWindows,
  );

  test('a desktop-only install selects each mode independently', () async {
    final game = title();
    await install('th11', 'th11');
    final solo = await desktop.installed(game, multiplayer: false);
    expect(solo?.profile.product, 'th11');
    expect(solo?.profile.flags, isEmpty);
    expect(await desktop.installed(game, multiplayer: true), isNull);
    await install('th11mp', 'th11-mp', room: true);
    final room = await desktop.installed(game, multiplayer: true);
    expect(room?.profile.product, 'th11mp');
    expect(room?.generation, generation);
    expect(await marker.exists(), isFalse);
  }, skip: !Platform.isLinux && !Platform.isWindows);

  test('desktop-only first launch discovers a verified receipt before asking for DATA', () async {
    final game = title();
    var prompts = 0;
    Future<GameLaunchStatus?> start() => service.start(
      game,
      multiplayer: false,
      isActive: () => true,
      requestData: () async {
        prompts++;
        return import(game);
      },
    );
    final receipt = await install('th11', 'th11');
    final valid = jsonDecode(await receipt.readAsString()) as Map;
    await receipt.delete();
    expect(await start(), GameLaunchStatus.nativeRuntimeUnavailable);
    for (final invalid in [
      {...valid, 'product': 'th11mp'},
      {...valid, 'target': 'windows-x64'},
      {...valid, 'sha256': '00' * 32},
      {...valid, 'entry': 'bin/th11-mp'},
    ]) {
      await receipt.writeAsString(jsonEncode(invalid));
      expect(await start(), GameLaunchStatus.nativeRuntimeUnavailable);
    }
    expect(await marker.exists(), isFalse);
    expect(prompts, 0);
    await receipt.writeAsString(jsonEncode(valid));
    expect(await start(), GameLaunchStatus.started);
    expect(await start(), GameLaunchStatus.started);
    expect(prompts, 1);
    expect(await marker.readAsLines(), ['th11', 'th11']);
  }, skip: !Platform.isLinux);

  test(
    'only the selected multiplayer release can prepare a desktop room',
    () async {
      final game = title();
      await import(game);
      await install('th11', 'th11', room: true);
      expect(await service.roomBuild(game), isNull);
      final wrong = await install('th11mp', 'th11-mp', room: true);
      final declaration = jsonDecode(await wrong.readAsString()) as Map;
      await wrong.writeAsString(
        jsonEncode({...declaration, 'product': 'th11'}),
      );
      expect(await service.roomBuild(game), isNull);
      expect(await marker.exists(), isFalse);
      await wrong.writeAsString(jsonEncode(declaration));
      expect((await service.roomBuild(game))?.generation, generation);
      expect(await marker.readAsLines(), ['th11mp']);
    },
    skip: !Platform.isLinux,
  );

  test(
    'room discovery times out when a helper inherits the output pipes',
    () async {
      final game = title();
      await import(game);
      await install('th11mp', 'th11-mp', room: true, holdOutput: true);
      await expectLater(
        service.roomBuild(game),
        throwsA(
          isA<PlatformException>()
              .having((error) => error.code, 'code', 'room_generation_failed')
              .having((error) => error.details['reason'], 'reason', 'timeout'),
        ),
      );
      await install('th11mp', 'th11-mp', room: true);
      expect((await service.roomBuild(game))?.generation, generation);
      expect(await marker.readAsLines(), ['th11mp', 'th11mp']);
    },
    skip: !Platform.isLinux,
  );

  test('a stale launch profile cannot redirect room preparation to a different game or mode', () async {
    for (final (product, target) in [('th11', 'th11'), ('th10mp', 'th10-mp')]) {
      await install(product, target, room: true);
      final game = title(
        profiles: {
          'multiplayer': {'product': product, 'target': target, 'flags': []},
        },
      );
      expect(await desktop.roomBuild(game), isNull);
      expect(await marker.exists(), isFalse);
    }
  }, skip: !Platform.isLinux);
}
