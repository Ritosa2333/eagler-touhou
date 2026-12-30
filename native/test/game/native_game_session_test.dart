import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/desktop_runtime.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/native_game_session.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/gamepad_preferences.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('touhouonline/native-game');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late TouchConfiguration touch;
  setUpAll(() async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    touch = await TouchPreferenceStore(KeyValueStore()).load('th10');
  });
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  group('Native launch profiles', () {
    Game title({bool disks = false}) => Game(
      id: 'desktop',
      number: '01',
      title: 'desktop',
      subtitle: '',
      category: BookCategory.windows,
      nameOrder: 0,
      multiplayer: true,
      settings: GameSettingsCatalog.fromJson({
        'highRefresh': false,
        'features': [],
        (disks ? 'nativeLaunch' : 'desktopLaunch'): {
          'single': {
            'product': 'desktop',
            'target': 'solo',
            'flags': ['vsync', if (disks) 'pc98Disks'],
            'supportsReplay': false,
          },
          'multiplayer': {
            'product': 'desktopmp',
            'target': 'room',
            'flags': ['desktopTouch', if (disks) 'pc98Disks'],
          },
        },
        'languages': [
          if (disks) ...[
            {'id': 'ja', 'title': '日本語', 'bytes': 0},
            {'id': 'lang_zh-hans', 'title': '简体中文', 'bytes': 0},
          ],
        ],
        'renderScales': [],
        'music': ['none'],
      }),
    );

    Future<GameLaunchStatus> start(
      NativeGameRuntime runtime,
      Game game, {
      String? replay,
    }) async => runtime.launch(
      game,
      multiplayer: false,
      preferences: GamePreferences.resolve(game, multiplayer: false),
      keyboardAliases: const {},
      gamepadMappings: await GamepadPreferenceStore(KeyValueStore())
          .load(game.id),
      localDuel: null,
      touch: touch,
      dataPath: 'archive',
      userDataPath: runtime.desktop?.root.path ?? 'saves',
      replayPath: replay,
    );

    tearDown(() => debugDefaultTargetPlatformOverride = null);

    test('desktop entries never request an Android activity', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      messenger.setMockMethodCallHandler(channel, (call) async {
        fail('Unexpected Android request ${call.method}');
      });
      const runtime = NativeGameRuntime();
      final game = title();
      expect(game.settings.nativeLaunch, isEmpty);
      expect(game.settings.languages, isEmpty);
      expect(await runtime.roomBuild(game), isNull);
      expect(
        await start(runtime, game),
        GameLaunchStatus.nativeRuntimeUnavailable,
      );
    });

    test(
      'Android receives the selected disk set and the game language',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.android;
        final game = title(disks: true);
        final root = await Directory.systemTemp.createTemp('disk-session-');
        addTearDown(() => root.delete(recursive: true));
        final archive = File.fromUri(root.uri.resolve('game.data'));
        final set = 'a' * 64;
        final disks = Directory.fromUri(
          root.uri.resolve('resources/$set/pc98'),
        );
        await disks.create(recursive: true);
        await File.fromUri(root.uri.resolve('resources.json'))
            .writeAsString('{"pc98":"$set/pc98"}');
        final launches = <Map>[];
        messenger.setMockMethodCallHandler(channel, (call) async {
          if (call.method != 'launch') return null;
          launches.add(call.arguments as Map);
          return {'started': true};
        });
        final pads = await GamepadPreferenceStore(KeyValueStore())
            .load(game.id);
        for (final room in [false, true]) {
          for (final language in ['ja', 'lang_zh-hans']) {
            final result =
                await NativeGameRuntime(
                  locale: () => language == 'ja' ? 'zh-CN' : 'ja',
                ).launch(
                  game,
                  multiplayer: room,
                  preferences: GamePreferences.resolve(
                    game,
                    multiplayer: room,
                    stored: {'language': language},
                  ),
                  keyboardAliases: const {},
                  gamepadMappings: pads,
                  localDuel: null,
                  touch: touch,
                  dataPath: archive.path,
                  userDataPath: root.path,
                  replayPath: null,
                  roomStart: room ? {'spectator': true} : null,
                );
            expect(result, GameLaunchStatus.started);
            final args = launches.last;
            expect(args['dataPath'], archive.path);
            expect(args['contentPath'], disks.path);
            expect(args['preferences']['language'], language);
            expect(args['roomStart'], room ? {'spectator': true} : null);
            expect(args['languagePath'], isNull);
          }
        }
      },
    );

    test('both disk modes follow game language independently of UI locale', () {
      debugDefaultTargetPlatformOverride = TargetPlatform.linux;
      final game = title(disks: true);
      for (final room in [false, true]) {
        for (final language in ['ja', 'lang_zh-hans']) {
          final options = GamePreferences.resolve(
            game,
            multiplayer: room,
            stored: {'language': language},
          );
          final args = desktopGameArguments(
            game.settings.runtime(room)!,
            options.values,
            locale: language == 'ja' ? 'zh-CN' : 'ja',
            archive: 'game.data',
            save: 'save',
            content: 'disks',
            replay: null,
            room: room,
          );
          expect(args, contains('--language'));
          expect(
            args[args.indexOf('--language') + 1],
            language == 'ja' ? 'ja' : 'zh-CN',
          );
          expect(args, isNot(contains('--save-language')));
        }
      }
    });

    test(
      'a solo installation cannot serve a room or unsupported replay',
      () async {
        debugDefaultTargetPlatformOverride = Platform.isWindows
            ? TargetPlatform.windows
            : TargetPlatform.linux;
        final root = await Directory.systemTemp.createTemp('desktop-profile-');
        addTearDown(() => root.delete(recursive: true));
        final runtime = NativeGameRuntime(
          desktop: DesktopGameSession(root: root),
        );
        final extension = Platform.isWindows ? '.exe' : '';
        final game = title();
        final solo = game.settings.runtime(false)!;
        final mp = game.settings.runtime(true)!;
        expect(solo.flags, {'vsync'});
        expect(mp.flags, {'desktopTouch'});
        final entry = File(
          '${root.path}/native-runtime/desktop/bin/solo$extension',
        );
        await entry.create(recursive: true);
        await entry.writeAsString('standalone');
        final installed = await DesktopRuntime.installed(
          root,
          game,
          multiplayer: false,
        );
        expect(installed?.entry.uri, entry.uri);
        expect(
          await DesktopRuntime.installed(root, game, multiplayer: true),
          isNull,
        );
        expect(
          await start(runtime, game, replay: 'saved.rpy'),
          GameLaunchStatus.nativeRuntimeUnavailable,
        );
      },
      skip: !Platform.isWindows && !Platform.isLinux,
    );
  });

  Future<GameLaunchStatus> launch({
    String game = 'th10',
    int music = 100,
    bool useGlobalSettings = false,
    Future<void> Function(Map<String, Object>)? save,
  }) => NativeGameSession().launch(
    game: game,
    multiplayer: false,
    useGlobalSettings: useGlobalSettings,
    dataPath: '/data/user/0/com.touhouonline.touhouonline/files/$game.data',
    userDataPath: '/data/user/0/com.touhouonline.touhouonline/files/saves',
    replayPath: null,
    preferences: {'bgmVolume': music, 'sfxVolume': 100, 'touchEnabled': true},
    keyboard: nativeKeyboardBindings({'KeyW': 'ArrowUp'}, null),
    gamepads: const [],
    touch: touch,
    locale: 'zh-CN',
    density: 3,
    onFirstFrame: () => fail('no swap was reported'),
    volumeSession: save == null
        ? null
        : GameVolumeSession((changes, _, _) async {
            if (changes.isNotEmpty) await save(changes);
            return changes;
          }),
  );

  test('competing launches cannot overlap preference recovery', () async {
    final pending = Completer<void>();
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'recoverPreferences') await pending.future;
      return call.method == 'launch' ? {'started': true} : null;
    });
    final first = launch();
    try {
      await expectLater(
        launch(),
        throwsA(
          isA<PlatformException>().having((e) => e.code, 'code', 'game_busy'),
        ),
      );
    } finally {
      pending.complete();
    }
    expect(await first, GameLaunchStatus.started);
    expect(await launch(), GameLaunchStatus.started);
  });

  test('Back during loading closes only its own run without saving', () async {
    final acknowledgements = <Object?>[];
    String? owner;
    bool? fire;
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'completePreferences') {
        acknowledgements.add(call.arguments);
      }
      if (call.method != 'launch') return null;
      final touch = (call.arguments as Map)['touch'] as Map;
      if (owner != null) {
        expect(touch['fireEnabled'], fire);
        return {'started': true};
      }
      owner = touch['volumeRun'] as String;
      fire = touch['fireEnabled'] as bool;
      return {'cancelled': true, 'bgmVolume': 15, 'fireEnabled': fire == false};
    });
    expect(
      await launch(save: (_) async => fail('cancelled settings')),
      GameLaunchStatus.cancelled,
    );
    expect(acknowledgements, [
      'th10',
      {'game': 'th10', 'volumeRun': owner},
    ]);
    expect(await launch(), GameLaunchStatus.started);
  });

  test('process death and a missing library are distinct from Back', () async {
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'launch') throw PlatformException(code: 'game_failed');
      return null;
    });
    await expectLater(
      launch(),
      throwsA(
        isA<PlatformException>().having((e) => e.code, 'code', 'game_failed'),
      ),
    );
    messenger.setMockMethodCallHandler(channel, (call) async {
      return call.method == 'launch' ? {'started': false} : null;
    });
    expect(await launch(), GameLaunchStatus.nativeRuntimeUnavailable);
  });

  test('a delayed result cannot acknowledge the current game', () async {
    for (final cancelled in [false, true]) {
      final ack = <Object?>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method == 'completePreferences') ack.add(call.arguments);
        if (call.method != 'launch') return null;
        return {
          'started': !cancelled,
          'cancelled': cancelled,
          'volumeRun': 'previous',
          'bgmVolume': 12,
        };
      });
      expect(
        await launch(save: (_) async => fail('stale write')),
        cancelled ? GameLaunchStatus.cancelled : GameLaunchStatus.started,
      );
      expect(ack, ['th10']);
    }
  });

  Future<void> firstFrame(String run) async {
    await messenger.handlePlatformMessage(
      channel.name,
      channel.codec.encodeMethodCall(MethodCall('firstFrame', run)),
      null,
    );
  }

  test('only this launch can signal a first frame before or at exit', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    final game = (await Game.load()).singleWhere((e) => e.id == 'th10');
    final pads = await GamepadPreferenceStore(KeyValueStore()).load(game.id);
    String? previous;
    for (final live in [false, true]) {
      var frames = 0;
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method != 'launch') return null;
        final run = (call.arguments as Map)['presentationRun'] as String;
        expect(run, isNot(previous));
        await firstFrame(previous ?? 'another-run');
        expect(frames, 0);
        if (live) {
          await firstFrame(run);
          await firstFrame(run);
          expect(frames, 1);
        }
        previous = run;
        return {'started': true, 'presentationRun': run, 'presented': true};
      });
      final status = await const NativeGameRuntime().launch(
        game,
        multiplayer: false,
        preferences: GamePreferences.resolve(game, multiplayer: false),
        keyboardAliases: const {},
        gamepadMappings: pads,
        localDuel: null,
        touch: touch,
        dataPath: 'th10.data',
        userDataPath: 'saves/chs',
        replayPath: null,
        onFirstFrame: () => frames++,
      );
      expect(status, GameLaunchStatus.started);
      await firstFrame(previous!);
      expect(frames, 1);
    }
  });

  test(
    'closing before presentation keeps committed settings and cancels',
    () async {
      final saved = <int>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method != 'launch') return null;
        final args = call.arguments as Map;
        final run = (args['touch'] as Map)['volumeRun'] as String;
        expect(args['presentationRun'], run);
        return {
          'started': true,
          'presentationRun': run,
          'presented': false,
          'volumeRun': run,
          'bgmVolume': 21,
        };
      });
      expect(
        await launch(
          save: (values) async => saved.add(values['bgmVolume'] as int),
        ),
        GameLaunchStatus.cancelled,
      );
      expect(saved, [21]);
    },
  );

  test(
    'old libraries use exit status and failed launches stay failures',
    () async {
      for (final failed in [false, true]) {
        messenger.setMockMethodCallHandler(channel, (call) async {
          if (call.method != 'launch') return null;
          final run = (call.arguments as Map)['presentationRun'] as String;
          if (failed) {
            throw PlatformException(
              code: 'game_failed',
              details: {'presentationRun': run, 'presented': false},
            );
          }
          return {'started': true};
        });
        if (failed) {
          await expectLater(
            launch(),
            throwsA(
              isA<PlatformException>().having(
                (e) => e.code,
                'code',
                'game_failed',
              ),
            ),
          );
        } else {
          expect(await launch(), GameLaunchStatus.started);
        }
      }
    },
  );

  test(
    'replay and room launches do not require a presentation receipt',
    () async {
      const file = 'replay/confirmed.rpy';
      final modes = <(bool, String?, bool)>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method != 'launch') return null;
        final args = call.arguments as Map;
        expect(args['languageScoped'], isTrue);
        expect(args['userDataPath'], 'saves/chs');
        expect(args.containsKey('presentationRun'), isFalse);
        modes.add((
          args['multiplayer'] as bool,
          args['replayPath'] as String?,
          args.containsKey('roomStart'),
        ));
        return {'started': true};
      });
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      final game = (await Game.load()).singleWhere((e) => e.id == 'th10');
      final pads = await GamepadPreferenceStore(KeyValueStore()).load(game.id);
      for (final (mp, room) in [(false, false), (true, false), (true, true)]) {
        final status = await const NativeGameRuntime().launch(
          game,
          multiplayer: mp,
          preferences: GamePreferences.resolve(game, multiplayer: mp),
          keyboardAliases: const {},
          gamepadMappings: pads,
          localDuel: null,
          touch: touch,
          dataPath: 'th10.data',
          userDataPath: 'saves/chs',
          replayPath: room ? null : file,
          roomStart: room ? const {'room': 'local'} : null,
        );
        expect(status, GameLaunchStatus.started);
      }
      expect(modes, [
        (false, file, false),
        (true, file, false),
        (true, null, true),
      ]);
    },
  );

  test(
    'crash recovery only applies to the original settings profile',
    () async {
      final results = <int>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        if (call.method == 'recoverPreferences') {
          return {
            'useGlobalSettings': true,
            'bgmVolume': 30,
            'initial_bgmVolume': 100,
          };
        }
        if (call.method == 'launch') {
          final request = call.arguments as Map;
          results.add((request['preferences'] as Map)['bgmVolume'] as int);
          expect(
            (request['touch'] as Map)['useGlobalSettings'],
            results.length == 2,
          );
          return {'started': true};
        }
        return null;
      });
      await launch();
      await launch(useGlobalSettings: true);
      expect(results, [100, 30]);
    },
  );

  test('local duel claims diagonals before general aliases', () async {
    final duel = (await LocalDuelStore(KeyValueStore()).load()).toggle(true);
    const keys = {'KeyR': 'KeyZ'};
    expect(nativeKeyboardBindings(keys, duel.toggle(false)), '0 1 21 29 0 0');
    final config = nativeKeyboardBindings(
      keys,
      duel,
    ).split(' ').map(int.parse).toList();
    expect(config.first, 1);
    expect(config.length, 2 + config[1] * 4);
    final rows = {
      for (var i = 2; i < config.length; i += 4)
        config[i]: config.sublist(i + 1, i + 4),
    };
    expect(rows[21], [0, 0x50, 0]); // R is up + left.
    expect(rows[29], [0, 1, 0]); // Z is shoot.
    expect(rows.values.any((row) => row.last != 0), isTrue);
  });

  test('saved gamepad follows the selected seat across restarts', () async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    const id = '[123,456,"Test Pad"]#0';
    final store = GamepadPreferenceStore(KeyValueStore());
    final defaults = await store.load('th09');
    expect(nativeGamepadBindings(defaults, null), isEmpty);
    final selected = defaults
        .change(enabled: true, selected: id)
        .change(
          profile: const PadProfile({
            'shoot': [PadControl.button(1)],
            'right': [PadControl.axis(0, 1)],
          }, .5),
        );
    await store.save('th09', selected);
    const binding = '123 456 0 16384 2 0 1 0 7 0 1 Test Pad';
    final preferences = LocalDuelStore(KeyValueStore());
    final duel = (await preferences.load()).toggle(true);
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    final game = (await Game.load()).singleWhere((e) => e.id == 'th09');
    final launches = <Map>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method != 'launch') return null;
      launches.add(call.arguments as Map);
      return {'started': true};
    });
    for (final seat in [1, 0]) {
      await preferences.save(
        duel.replace(
          seat,
          duel.players[seat].change(gamepad: true, controller: id),
        ),
      );
      final pads = await GamepadPreferenceStore(KeyValueStore()).load('th09');
      final local = await LocalDuelStore(KeyValueStore()).load();
      final status = await const NativeGameRuntime().launch(
        game,
        multiplayer: false,
        preferences: GamePreferences.resolve(game, multiplayer: false),
        keyboardAliases: const {},
        gamepadMappings: pads,
        localDuel: local,
        touch: touch,
        dataPath: 'th09.data',
        userDataPath: 'saves',
        replayPath: null,
      );
      expect(status, GameLaunchStatus.started);
      final bindings = launches.last['gamepads'] as List;
      expect(bindings[seat], binding);
      expect(bindings[1 - seat], '');
      final keys = (launches.last['keyboard'] as String)
          .split(' ')
          .map(int.parse)
          .toList();
      expect(keys.first, 1);
      expect(keys[1], greaterThan(0));
      for (var i = 2; i < keys.length; i += 4) {
        expect(keys[i + 2 + seat], 0);
        expect(keys[i + 3 - seat], isNonZero);
      }
      expect(nativeGamepadBindings(pads, null), [binding, '']);
    }
    expect(launches, hasLength(2));
  });

  test('launch selects the current game function key', () async {
    final sent = <Map>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method != 'launch') return null;
      sent.add((call.arguments as Map)['touch'] as Map);
      return {'started': true};
    });
    for (final game in ['th11', 'th128', 'th10']) {
      expect(await launch(game: game), GameLaunchStatus.started);
    }
    expect(sent[0]['functionKey'], {
      'keyCode': 67,
      'label': 'C',
      'hold': false,
    });
    expect(sent[1]['functionKey'], {'keyCode': 90, 'label': 'Z', 'hold': true});
    expect(sent[2].containsKey('functionKey'), isFalse);
  });

  test(
    'th09 starts with its own touch layout and preference receipt',
    () async {
      final calls = <MethodCall>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        return call.method == 'launch' ? {'started': true} : null;
      });
      expect(await launch(game: 'th09'), GameLaunchStatus.started);
      final values =
          calls.singleWhere((call) => call.method == 'launch').arguments as Map;
      expect(values['game'], 'th09');
      expect(values['dataPath'], endsWith('/th09.data'));
      expect((values['touch'] as Map)['enabled'], isTrue);
      expect(values['keyboard'], '0 1 26 82 0 0');
      expect((values['touch'] as Map)['profiles'].keys, [
        'portrait',
        'landscape',
      ]);
      expect(
        calls
            .where((call) => call.method != 'launch')
            .map((call) => call.arguments),
        everyElement('th09'),
      );
    },
  );

  test('restores committed volume after parent death, preserving App-lived fire choice', () async {
    final launches = <Map>[], saved = <Map<String, Object>>[];
    var recovered = true;
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'recoverPreferences') {
        return recovered ? {'bgmVolume': 35, 'initial_bgmVolume': 100} : {};
      }
      if (call.method == 'launch') {
        launches.add(call.arguments as Map);
        return {
          'started': true,
          'bgmVolume': 35,
          'sfxVolume': 100,
          'fireEnabled': !recovered,
        };
      }
      return null;
    });
    expect(
      await launch(
        save: (values) async {
          saved.add(values);
        },
      ),
      GameLaunchStatus.started,
    );
    expect((launches.first['preferences'] as Map)['bgmVolume'], 35);
    expect(saved.first, {'bgmVolume': 35});
    expect((launches.first['touch'] as Map)['fireEnabled'], isTrue);
    recovered = false;
    expect(await launch(music: 35), GameLaunchStatus.started);
    expect((launches.last['touch'] as Map)['fireEnabled'], isFalse);
  });

  test('a newer launcher value wins over an older child receipt', () async {
    Map? snapshot;
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'recoverPreferences') {
        return {'bgmVolume': 35, 'initial_bgmVolume': 100};
      }
      if (call.method == 'launch') {
        snapshot = call.arguments as Map;
        return {'started': true, 'fireEnabled': true};
      }
      return null;
    });
    expect(await launch(music: 60), GameLaunchStatus.started);
    expect((snapshot!['preferences'] as Map)['bgmVolume'], 60);
  });

  test(
    'a failed preference write leaves the recovery receipt unacknowledged',
    () async {
      final calls = <String>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        return {'bgmVolume': 35, 'initial_bgmVolume': 100};
      });
      await expectLater(
        launch(
          save: (_) async {
            throw StateError('disk full');
          },
        ),
        throwsStateError,
      );
      expect(calls, ['recoverPreferences']);
    },
  );

  test('a failed game exit still returns committed preferences before reporting failure', () async {
    Map<String, Object>? saved;
    final calls = <String>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call.method);
      if (call.method == 'recoverPreferences') return {};
      if (call.method == 'launch') {
        throw PlatformException(
          code: 'game_failed',
          details: {'bgmVolume': 45, 'sfxVolume': 50, 'fireEnabled': true},
        );
      }
      return null;
    });
    await expectLater(
      launch(
        save: (values) async {
          saved = values;
        },
      ),
      throwsA(isA<PlatformException>()),
    );
    expect(saved, {'bgmVolume': 45, 'sfxVolume': 50});
    expect(calls.last, 'completePreferences');
  });
}
