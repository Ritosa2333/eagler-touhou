import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/desktop_volume.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/game/presentation/game_settings_controller.dart';
import 'package:touhouonline/shared/domain/game.dart';

import '../app/widget_test.dart' as launcher;

class _Storage extends KeyValueStore {
  bool fail = false;
  Completer<void>? pending;

  @override
  Future<void> setString(String key, String value) async {
    if (key == 'game-options.v2.global' && pending != null) {
      await pending!.future;
    }
    if (fail && key == 'game-options.v2.global') {
      fail = false;
      throw const FileSystemException('volume write rejected');
    }
    await super.setString(key, value);
  }
}

const _android = MethodChannel('touhouonline/native-game');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const initial = {'bgmVolume': 100, 'sfxVolume': 100};
  const changed = {'bgmVolume': 12, 'sfxVolume': 31};
  late Game game, other;
  late GamePreferenceStore preferences;
  setUpAll(() async {
    final games = await Game.load();
    game = games.singleWhere((item) => item.id == 'th11');
    other = games.singleWhere((item) => item.id == 'th15');
  });
  setUp(() {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    preferences = GamePreferenceStore(_Storage());
  });
  GameVolumeSession session({bool global = true}) =>
      preferences.volumeSession(game, multiplayer: false, global: global);

  Future<(Finder, Finder)> openVolume(WidgetTester tester) async {
    await tester.pumpWidget(
      launcher.fixture(
        games: [game],
        initialLocation: '/game/th11/settings',
        gamePreferences: preferences,
        accountApi: launcher.FixtureAccountApi(),
      ),
    );
    await tester.pumpAndSettle();
    final volume = find.byKey(const PageStorageKey('volume'));
    await tester.ensureVisible(volume);
    await tester.pumpAndSettle();
    await tester.tap(volume);
    await tester.pumpAndSettle();
    Finder slider(String field) => find.descendant(
      of: find.byKey(ValueKey(field)),
      matching: find.byType(Slider),
    );
    return (slider('bgmVolume'), slider('sfxVolume'));
  }

  for (final receiptFirst in [false, true]) {
    testWidgets(
      'canceled drag preserves a global volume receipt (exit first: $receiptFirst)',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(320, 800);
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final run = session();
        expect(await run.prepare({}, null), initial);
        final (music, _) = await openVolume(tester);
        await tester.ensureVisible(music);
        await tester.pumpAndSettle();

        final drag = await tester.startGesture(tester.getCenter(music));
        await drag.moveBy(const Offset(-25, 0));
        await tester.pumpAndSettle();
        final preview = tester.widget<Slider>(music).value;
        expect(preview, inExclusiveRange(12, 100));
        if (receiptFirst) {
          expect(await run.finish(changed, run.run), changed);
          await tester.pumpAndSettle();
          expect(tester.widget<Slider>(music).value, preview);
        }
        await drag.cancel();
        await tester.pumpAndSettle();
        expect(tester.widget<Slider>(music).value, receiptFirst ? 12 : 100);
        if (!receiptFirst) {
          expect(await run.finish(changed, run.run), changed);
          await tester.pumpAndSettle();
        }
        Future<int> sharedMusic() async {
          final fresh = GamePreferenceStore(KeyValueStore());
          final values = await fresh.load(other, multiplayer: true);
          expect(values.values['sfxVolume'], 31);
          return values.values['bgmVolume'] as int;
        }

        expect(await sharedMusic(), 12);

        // Non-pointer controls commit without a pointer-up event.
        tester.semantics.increase(find.semantics.byValue('12%'));
        await tester.pumpAndSettle();
        expect(await sharedMusic(), 13);
        final focus = find.descendant(
          of: music,
          matching: find.byType(FocusableActionDetector),
        );
        tester.widget<FocusableActionDetector>(focus).focusNode!.requestFocus();
        await tester.pumpAndSettle();
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
        await tester.pumpAndSettle();
        expect(await sharedMusic(), 14);
      },
    );
  }

  for (final receiptFirst in [false, true]) {
    testWidgets(
      'a private drag cannot write a newly shared profile (exit first: $receiptFirst)',
      (tester) async {
        await preferences.save(
          game,
          GamePreferences.scopeKey,
          false,
          multiplayer: false,
        );
        await preferences.save(game, 'bgmVolume', 62, multiplayer: false);
        final run = session(global: false);
        await run.prepare({}, null);
        final (music, _) = await openVolume(tester);
        await tester.ensureVisible(music);
        await tester.pumpAndSettle();
        final drag = await tester.startGesture(tester.getCenter(music));
        await drag.moveBy(const Offset(-22, 0));
        await tester.pumpAndSettle();
        final editor = GamePreferenceStore(KeyValueStore());
        await editor.save(
          game,
          GamePreferences.scopeKey,
          true,
          multiplayer: false,
        );
        await editor.save(other, 'bgmVolume', 49, multiplayer: true);
        final preview = tester.widget<Slider>(music).value;
        if (receiptFirst) {
          await run.finish(changed, run.run);
          await tester.pumpAndSettle();
          expect(tester.widget<Slider>(music).value, preview);
        }
        await drag.up();
        await tester.pumpAndSettle();
        final shared = await editor.load(other, multiplayer: true);
        expect(shared.values['bgmVolume'], 49);
        expect(tester.widget<Slider>(music).value, 49);
        expect(find.byType(SnackBar), findsOneWidget);
        final local = await editor.save(
          game,
          GamePreferences.scopeKey,
          false,
          multiplayer: false,
        );
        expect(local.values['bgmVolume'], 62);
      },
    );
  }

  testWidgets('external confirmations refresh idle fields during a drag', (
    tester,
  ) async {
    final run = session();
    expect(await run.prepare({}, null), initial);
    final (music, effects) = await openVolume(tester);
    await tester.ensureVisible(music);
    await tester.pumpAndSettle();
    final drag = await tester.startGesture(tester.getCenter(music));
    await drag.moveBy(const Offset(-22, 0));
    await tester.pumpAndSettle();
    final preview = tester.widget<Slider>(music).value;
    final editor = GamePreferenceStore(KeyValueStore());
    await editor.save(other, 'bgmVolume', 49, multiplayer: true);
    await editor.save(other, 'sfxVolume', 27, multiplayer: true);
    expect(await run.finish(changed, run.run), {
      'bgmVolume': 49,
      'sfxVolume': 27,
    });
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(music).value, preview);
    expect(tester.widget<Slider>(effects).value, 27);
    await drag.cancel();
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(music).value, 49);
  });

  for (final release in [
    'same frame',
    'during save',
    'cancel',
    'failed save',
  ]) {
    testWidgets('two volume sliders finish independently ($release)', (
      tester,
    ) async {
      final storage = _Storage();
      preferences = GamePreferenceStore(storage);
      final (music, effects) = await openVolume(tester);
      await tester.ensureVisible(effects);
      await tester.pumpAndSettle();
      final first = await tester.startGesture(tester.getCenter(music));
      await first.moveBy(const Offset(-24, 0));
      final second = await tester.startGesture(tester.getCenter(effects));
      await second.moveBy(const Offset(28, 0));
      await tester.pumpAndSettle();
      final bgm = tester.widget<Slider>(music).value.toInt();
      final sfx = tester.widget<Slider>(effects).value.toInt();
      expect(bgm, lessThan(100));
      expect(sfx, lessThan(100));
      storage.pending = Completer<void>();
      storage.fail = release == 'failed save';
      await second.up();
      if (release != 'same frame') {
        await tester.pumpAndSettle();
        final scope = find.byKey(const ValueKey(GamePreferences.scopeKey));
        expect(tester.widget<SwitchListTile>(scope).onChanged, isNull);
      }
      if (release == 'cancel') {
        await first.cancel();
      } else {
        await first.up();
      }
      storage.pending!.complete();
      await tester.pumpAndSettle();
      final saved = await preferences.load(game, multiplayer: false);
      expect(saved.values['bgmVolume'], release == 'cancel' ? 100 : bgm);
      expect(saved.values['sfxVolume'], release == 'failed save' ? 100 : sfx);
      expect(tester.widget<Slider>(music).value, saved.values['bgmVolume']);
      expect(tester.widget<Slider>(effects).value, saved.values['sfxVolume']);
      expect(
        find.byType(SnackBar),
        release == 'failed save' ? findsOneWidget : findsNothing,
      );
    });
  }

  testWidgets('switching back to shared voice shows the latest confirmation', (
    tester,
  ) async {
    await openVolume(tester);
    final voice = find.descendant(
      of: find.byKey(const ValueKey('quickChatVolume')),
      matching: find.byType(Slider),
    );
    final editor = LauncherPreferences(KeyValueStore(), ThemeMode.dark, true);
    await editor.setQuickChatVolume(27);
    final scope = find.byKey(const ValueKey(GamePreferences.scopeKey));
    for (final global in [false, true]) {
      await tester.ensureVisible(scope);
      await tester.pumpAndSettle();
      await tester.tap(scope);
      await tester.pumpAndSettle();
      expect(tester.widget<SwitchListTile>(scope).value, global);
      expect(tester.widget<Slider>(voice).value, 27);
    }
  });

  testWidgets('an open settings page reflects the accepted exit fields', (
    tester,
  ) async {
    final run = session();
    expect(await run.prepare({}, null), initial);
    final (music, effects) = await openVolume(tester);
    await tester.ensureVisible(music);
    await tester.pumpAndSettle();
    await tester.tap(music);
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(music).value, 50);
    expect(await run.finish(changed, run.run), {
      'bgmVolume': 50,
      'sfxVolume': 31,
    });
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(music).value, 50);
    expect(tester.widget<Slider>(effects).value, 31);

    // A preview stays under the pointer, but only the release can save it.
    final next = session();
    await next.prepare({}, null);
    await tester.ensureVisible(effects);
    await tester.pumpAndSettle();
    final drag = await tester.startGesture(tester.getCenter(effects));
    await tester.pump(const Duration(milliseconds: 200));
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(effects).value, 50);
    const receipt = {'bgmVolume': 12, 'sfxVolume': 19};
    expect(await next.finish(receipt, next.run), receipt);
    await tester.pumpAndSettle();
    expect(tester.widget<Slider>(music).value, 12);
    expect(tester.widget<Slider>(effects).value, 50);
    expect(find.text('50%'), findsOneWidget);
    await drag.up();
    await tester.pumpAndSettle();
    final saved = await preferences.load(game, multiplayer: false);
    expect(saved.values['bgmVolume'], 12);
    expect(saved.values['sfxVolume'], 50);
  });

  test(
    'a newer run rejects old receipts even with identical initial volumes',
    () async {
      final old = session(), next = session(), latest = session();
      await old.prepare({}, null);
      await next.prepare({}, null);
      expect(await old.finish(changed, old.run), initial);
      expect(await latest.prepare(changed, old.run), initial);
      expect(await latest.finish({}, latest.run), initial);
      expect(await latest.finish(changed, latest.run), initial);
    },
  );
  test('a late desktop file cannot retire the current volume owner', () async {
    final old = session(), current = session(), next = session();
    await old.prepare({}, null);
    await current.prepare({}, null);
    final root = await Directory.systemTemp.createTemp('volume-delivery-');
    addTearDown(() => root.delete(recursive: true));
    final file = File('${root.path}/.eagler-volume.json');
    Future<void> publish(String run) async {
      await file.writeAsString(
        jsonEncode({
          'global': 1,
          'initial': 100,
          'initialSfx': 100,
          'volumeRun': run,
          ...changed,
        }),
      );
    }

    await publish(old.run);
    expect(await recoverVolumes(file, initial, true, current.finish), initial);
    expect(await file.exists(), isFalse);
    await publish(current.run);
    expect(await recoverVolumes(file, initial, true, next.prepare), changed);
  });
  test(
    'an edit from another global title only claims the edited channel',
    () async {
      final run = session();
      await run.prepare({}, null);
      for (final value in [0, 100]) {
        await preferences.save(other, 'sfxVolume', value, multiplayer: true);
      }
      expect(await run.finish(changed, run.run), {
        'bgmVolume': 12,
        'sfxVolume': 100,
      });
    },
  );
  test('switching profiles twice invalidates the prior owner', () async {
    final run = session();
    await run.prepare({}, null);
    for (final global in [false, true]) {
      await preferences.save(
        game,
        GamePreferences.scopeKey,
        global,
        multiplayer: false,
      );
    }
    expect(await run.finish(changed, run.run), initial);
  });
  test(
    'per-game profiles stay separate from edits in a global profile',
    () async {
      await preferences.save(
        game,
        GamePreferences.scopeKey,
        false,
        multiplayer: false,
      );
      final run = session(global: false);
      await run.prepare({}, null);
      await preferences.save(other, 'bgmVolume', 55, multiplayer: false);
      expect(await run.finish(changed, run.run), changed);
      expect(
        (await preferences.load(other, multiplayer: false)).values['bgmVolume'],
        55,
      );
    },
  );
  final host = Platform.environment['TOUHOU_TEST_VOLUME_HOST'];
  for (final platform in [
    TargetPlatform.android,
    if (Platform.isWindows) TargetPlatform.windows,
    if (Platform.isLinux) TargetPlatform.linux,
  ]) {
    for (final scenario in [
      'no edit',
      'confirm',
      'restore',
      'failed edit',
      'failed receipt',
    ]) {
      test(
        '$platform launches after $scenario with only accepted volume changes',
        () async {
          debugDefaultTargetPlatformOverride = platform;
          addTearDown(() => debugDefaultTargetPlatformOverride = null);
          SharedPreferencesAsyncPlatform.instance =
              InMemorySharedPreferencesAsync.empty();
          final storage = _Storage();
          final root = await Directory.systemTemp.createTemp('launch-volume-');
          addTearDown(() => root.delete(recursive: true));
          final catalog = jsonDecode(
            File('assets/game_catalog.json').readAsStringSync(),
          ) as List;
          final row = catalog.singleWhere(
            (item) => item['id'] == 'th11',
          ) as Map<String, dynamic>;
          final bytes = utf8.encode('archive fixture');
          final game = Game.fromJson({
            ...row,
            'data': {
              'name': 'th11.dat',
              'bytes': bytes.length,
              'sha256': sha256.convert(bytes).toString(),
            },
          });
          final resources = GameResources(appDirectory: () async => root);
          await resources.importData(game, (
            name: 'th11.dat',
            length: () async => bytes.length,
            read: () => Stream.value(bytes),
          ), progress: (_) {});
          final files = GameUserFiles(appDirectory: () async => root);
          final saves = await files
              .workspace(game, multiplayer: false, language: 'ja')!
              .directory();
          final store = GamePreferenceStore(storage);
          Future<GameLaunchStatus?> start(GamePreferenceStore preferences) =>
              GameLaunchService(
                NativeGameRuntime(desktop: DesktopGameSession(root: root)),
                preferences,
                resources,
                files,
              ).start(game, multiplayer: false, isActive: () => true);
          final launched = Completer<void>();
          final exit = Completer<void>();
          final observed = <List<int>>[];
          Map<String, Object?>? pending;
          final android = platform == TargetPlatform.android;
          if (android) {
            addTearDown(
              () => messenger.setMockMethodCallHandler(_android, null),
            );
            messenger.setMockMethodCallHandler(_android, (call) async {
              switch (call.method) {
                case 'recoverPreferences':
                  return pending;
                case 'completePreferences':
                  pending = null;
                  return null;
                case 'launch':
                  final args = call.arguments as Map;
                  final values = args['preferences'] as Map,
                      touch = args['touch'] as Map;
                  final music = values['bgmVolume'] as int,
                      effects = values['sfxVolume'] as int;
                  observed.add([music, effects]);
                  if (launched.isCompleted) return {'started': true};
                  launched.complete();
                  await exit.future;
                  pending = {
                    'initial_bgmVolume': music,
                    'initial_sfxVolume': effects,
                    'useGlobalSettings': true,
                    'volumeRun': ?touch['volumeRun'],
                    'bgmVolume': 12,
                    'sfxVolume': 31,
                  };
                  return {'started': true, ...pending!};
                default:
                  throw StateError(call.method);
              }
            });
          } else {
            final entry = Platform.isWindows ? 'th11.exe' : 'th11';
            final program = File('${root.path}/native-runtime/th11/bin/$entry');
            await program.create(recursive: true);
            if (host != null) {
              await File(host).copy(program.path);
            } else {
              await program.writeAsString(r'''#!/bin/sh
echo "$EAGLER_BGM_VOLUME $EAGLER_SFX_VOLUME" >> observed
if test -f release; then exit 0; fi
i=0
while ! test -f release; do i=$((i+1)); test $i -le 500 || exit 1; sleep .01; done
printf '{"global":%s,"initial":%s,"initialSfx":%s,"bgmVolume":12,"sfxVolume":31,"volumeRun":"%s"}' "$EAGLER_VOLUME_GLOBAL" "$EAGLER_BGM_VOLUME" "$EAGLER_SFX_VOLUME" "$EAGLER_VOLUME_RUN" > .eagler-volume.json
''');
            }
            if (!Platform.isWindows) {
              expect(
                (await Process.run('chmod', ['+x', program.path])).exitCode,
                0,
              );
            }
          }
          final first = start(store);
          try {
            if (android) {
              await launched.future.timeout(const Duration(seconds: 3));
            } else {
              for (
                var i = 0;
                i < 300 && !File('${saves.path}/observed').existsSync();
                i++
              ) {
                await Future<void>.delayed(const Duration(milliseconds: 10));
              }
              expect(File('${saves.path}/observed').existsSync(), isTrue);
            }
            final controls = GameSettingsController(
              game: game,
              multiplayer: true,
              store: store,
            );
            addTearDown(controls.dispose);
            final settings = await controls.initial;
            Future<bool> edit(int value) =>
                controls.save(controls.updated ?? settings, 'bgmVolume', value);
            if (scenario == 'confirm' ||
                scenario == 'restore' ||
                scenario == 'failed receipt') {
              expect(await edit(49), isTrue);
            }
            if (scenario == 'restore' || scenario == 'failed receipt') {
              expect(await edit(100), isTrue);
            }
            if (scenario == 'failed edit') {
              storage.fail = true;
              expect(await edit(49), isFalse);
              expect(controls.updated, isNull);
            }
            if (scenario == 'failed receipt') storage.fail = true;
          } finally {
            if (android) {
              exit.complete();
            } else {
              await File('${saves.path}/release').create(recursive: true);
            }
          }
          if (scenario == 'failed receipt') {
            await expectLater(first, throwsA(isA<FileSystemException>()));
            expect(
              android
                  ? pending != null
                  : File('${saves.path}/.eagler-volume.json').existsSync(),
              isTrue,
            );
          } else {
            expect(await first, GameLaunchStatus.started);
          }
          final fresh = GamePreferenceStore(storage);
          expect(await start(fresh), GameLaunchStatus.started);
          final expected = switch (scenario) {
            'confirm' => 49,
            'restore' || 'failed receipt' => 100,
            _ => 12,
          };
          if (!android) {
            for (final line in await File(
              '${saves.path}/observed',
            ).readAsLines()) {
              observed.add(line.split(' ').map(int.parse).toList());
            }
          }
          expect(observed, [
            [100, 100],
            [expected, 31],
          ]);
          final reopened = await fresh.load(game, multiplayer: false);
          expect(reopened.values['bgmVolume'], expected);
          expect(reopened.values['sfxVolume'], 31);
        },
        skip: platform == TargetPlatform.windows && host == null
            ? 'Set TOUHOU_TEST_VOLUME_HOST to the launcher-volume executable'
            : false,
      );
    }
  }
}
