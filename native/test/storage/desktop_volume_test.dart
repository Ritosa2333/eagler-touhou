import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show ThemeMode;
import 'package:path_provider_linux/path_provider_linux.dart';
import 'package:path_provider_windows/path_provider_windows.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_linux/shared_preferences_linux.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:shared_preferences_windows/shared_preferences_windows.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/features/game/data/desktop_volume.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/shared/domain/game.dart';

class _LinuxPath extends PathProviderLinux {
  _LinuxPath(this.root);
  final Future<String> Function() root;
  @override
  Future<String> getApplicationSupportPath() => root();
}

class _WindowsPath extends PathProviderWindows {
  _WindowsPath(this.root);
  final Future<String> Function() root;
  @override
  Future<String> getApplicationSupportPath() => root();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Game game, other;
  setUpAll(() async {
    final games = await Game.load();
    game = games.singleWhere((item) => item.id == 'th11');
    other = games.singleWhere((item) => item.id == 'th15');
  });
  const baseline = {'bgmVolume': 100, 'sfxVolume': 100};
  const changed = {'bgmVolume': 12, 'sfxVolume': 31};
  for (final platform in ['linux', 'windows']) {
    group(platform, () {
      late Directory root;
      late File db;
      late KeyValueStore storage;
      late Future<String> Function() readDirectory;

      SharedPreferencesAsyncPlatform plugin(Future<String> Function() path) =>
          platform == 'linux'
          ? (SharedPreferencesAsyncLinux()..pathProvider = _LinuxPath(path))
          : (SharedPreferencesAsyncWindows()
              ..pathProvider = _WindowsPath(path));

      Future<String> path() async => root.path;
      Future<String?> onDisk(String key) =>
          plugin(path).getString(key, const SharedPreferencesOptions());

      GamePreferenceStore open() {
        SharedPreferencesAsyncPlatform.instance = plugin(path);
        storage = KeyValueStore.withReadback(() => plugin(readDirectory));
        return GamePreferenceStore(storage);
      }

      setUp(() async {
        final previous = SharedPreferencesAsyncPlatform.instance;
        root = await Directory.systemTemp.createTemp('volume-disk-');
        addTearDown(() async {
          SharedPreferencesAsyncPlatform.instance = previous;
          await root.delete(recursive: true);
        });
        db = File('${root.path}/shared_preferences.json');
        readDirectory = path;
      });

      // Deny file creation even under accounts that can write read-only files.
      Future<void> blocked(Future<void> Function() action) async {
        final hold = await db.rename('${db.path}.previous');
        final block = await Directory(db.path).create();
        try {
          await action();
        } finally {
          await block.delete();
          await hold.rename(db.path);
        }
      }

      test(
        'failed shared voice save keeps the confirmed value for retry',
        () async {
          open();
          final launcher = LauncherPreferences(storage, ThemeMode.dark, true);
          await launcher.setQuickChatVolume(63);
          await blocked(() async {
            await expectLater(
              launcher.setQuickChatVolume(35),
              throwsA(isA<FileSystemException>()),
            );
            expect(launcher.quickChatVolume, 63);
          });
          await launcher.setQuickChatVolume(35);
          expect(launcher.quickChatVolume, 35);
          expect(
            await plugin(path)
                .getInt(quickChatVolumeKey, const SharedPreferencesOptions()),
            35,
          );
        },
      );

      test(
        'confirming the displayed voice replaces an external edit',
        () async {
          open();
          final launcher = LauncherPreferences(storage, ThemeMode.dark, true);
          open();
          final editor = LauncherPreferences(storage, ThemeMode.dark, true);
          await editor.setQuickChatVolume(27);
          await launcher.setQuickChatVolume(100);
          expect(
            await plugin(path)
                .getInt(quickChatVolumeKey, const SharedPreferencesOptions()),
            100,
          );
        },
      );

      for (final restore in [false, true]) {
        test('another launcher confirms music, restore=$restore', () async {
          final first = open();
          final session = first.volumeSession(
            game,
            multiplayer: false,
            global: true,
          );
          expect(await session.prepare({}, null), baseline);
          // A separate desktop plugin reads and writes the same file.
          final editor = open();
          await editor.save(other, 'bgmVolume', 63, multiplayer: true);
          if (restore) {
            await editor.save(other, 'bgmVolume', 100, multiplayer: true);
          }
          final expected = {...changed, 'bgmVolume': restore ? 100 : 63};
          expect(await session.finish(changed, session.run), expected);
          final reopened = await open().load(other, multiplayer: true);
          expect(reopened.values['bgmVolume'], expected['bgmVolume']);
          expect(reopened.values['sfxVolume'], changed['sfxVolume']);
        });
      }

      test(
        'external volumes notify once even when no receipt fields apply',
        () async {
          final first = open();
          var notifications = 0;
          first.volumeReceipts.addListener(() => notifications++);
          final session = first.volumeSession(
            game,
            multiplayer: false,
            global: true,
          );
          expect(await session.prepare({}, null), baseline);
          final editor = open();
          await editor.save(other, 'bgmVolume', 49, multiplayer: true);
          await editor.save(other, 'sfxVolume', 27, multiplayer: true);
          await first.load(game, multiplayer: false);
          expect(notifications, 0);
          expect(await session.finish(changed, session.run), {
            'bgmVolume': 49,
            'sfxVolume': 27,
          });
          expect(notifications, 1);
          await session.finish({}, session.run);
          await first.load(game, multiplayer: false);
          expect(notifications, 1);
        },
      );

      test('unrelated saves preserve edits from another launcher', () async {
        final first = open();
        final original = storage;
        final session = first.volumeSession(
          game,
          multiplayer: false,
          global: true,
        );
        expect(await session.prepare({}, null), baseline);
        await open().save(other, 'bgmVolume', 63, multiplayer: true);
        await original.setInt('position', 42);

        final expected = {...changed, 'bgmVolume': 63};
        expect(await session.finish(changed, session.run), expected);
        final reopened = await open().load(game, multiplayer: false);
        expect(reopened.values['bgmVolume'], 63);
        expect(reopened.values['sfxVolume'], 31);
        expect(await storage.getInt('position'), 42);
      });

      test('a later game in another launcher keeps its receipt', () async {
        final first = open().volumeSession(
          game,
          multiplayer: false,
          global: true,
        );
        expect(await first.prepare({}, null), baseline);
        final second = open().volumeSession(
          other,
          multiplayer: true,
          global: true,
        );
        expect(await second.prepare({}, null), baseline);
        expect(await first.finish(changed, first.run), baseline);
        const latest = {'bgmVolume': 59, 'sfxVolume': 11};
        expect(await second.finish(latest, second.run), latest);
        final saved = await open().load(game, multiplayer: false);
        expect(saved.values['bgmVolume'], 59);
        expect(saved.values['sfxVolume'], 11);
      });

      test(
        'another launcher switches away from the active profile and back',
        () async {
          final first = open();
          final session = first.volumeSession(
            game,
            multiplayer: false,
            global: true,
          );
          expect(await session.prepare({}, null), baseline);
          final editor = open();
          for (final global in [false, true]) {
            await editor.save(
              game,
              GamePreferences.scopeKey,
              global,
              multiplayer: false,
            );
          }
          expect(await session.finish(changed, session.run), baseline);
          final reopened = await open().load(game, multiplayer: false);
          expect(reopened.values['bgmVolume'], 100);
          expect(reopened.values['sfxVolume'], 100);
        },
      );

      for (final global in [true, false]) {
        test(
          'global=$global retries an unacknowledged receipt after disk failure',
          () async {
            final store = open();
            if (!global) {
              await store.save(
                game,
                GamePreferences.scopeKey,
                false,
                multiplayer: false,
              );
            }
            final run = store.volumeSession(
              game,
              multiplayer: false,
              global: global,
            );
            expect(await run.prepare({}, null), baseline);
            final receipt = File('${root.path}/.eagler-volume.json');
            await receipt.writeAsString(
              jsonEncode({
                'initial': 100,
                'initialSfx': 100,
                'global': global ? 1 : 0,
                'volumeRun': run.run,
                ...changed,
              }),
            );
            Future<Map<String, int>> finish() =>
                recoverVolumes(receipt, baseline, global, run.finish);
            final key = 'game-options.v2.${global ? 'global' : game.id}';
            final previous = await onDisk(key);
            expect(previous, contains(run.run));
            await blocked(() async {
              await expectLater(
                store.save(game, 'bgmVolume', 49, multiplayer: true),
                throwsA(isA<FileSystemException>()),
              );
              expect(await storage.getString(key), previous);
              await expectLater(finish(), throwsA(isA<FileSystemException>()));
            });
            expect(await receipt.exists(), isTrue);
            expect(await storage.getString(key), previous);
            expect(await onDisk(key), previous);
            readDirectory = () async {
              if (await onDisk(key) == previous) return root.path;
              throw const FileSystemException('read denied');
            };
            await expectLater(finish(), throwsA(isA<FileSystemException>()));
            expect(await receipt.exists(), isTrue);
            expect(await storage.getString(key), previous);
            expect(await onDisk(key), isNot(previous));
            readDirectory = path;
            expect(await finish(), changed);
            expect(await receipt.exists(), isFalse);
            final reopened = await open().load(game, multiplayer: false);
            expect(reopened.values['bgmVolume'], 12);
            expect(reopened.values['sfxVolume'], 31);
          },
        );
      }

      test(
        'unrelated writes preserve a save after its readback fails',
        () async {
          open();
          final observer = KeyValueStore();
          await observer.setStringList('names', ['player']);
          await storage.setBool('enabled', true);
          await storage.setDouble('scale', 1.25);
          await storage.commitString('volume', 'previous');
          readDirectory = () async {
            if (await onDisk('volume') == 'previous') return root.path;
            throw const FileSystemException('read denied');
          };
          await expectLater(
            storage.commitString('volume', 'first'),
            throwsA(isA<FileSystemException>()),
          );
          expect(await observer.getString('volume'), 'previous');
          expect(await onDisk('volume'), 'first');
          readDirectory = path;
          await observer.setInt('position', 42);
          expect(await storage.getString('volume'), 'first');
          expect(await onDisk('volume'), 'first');
          expect(await observer.getStringList('names'), ['player']);
          expect(await observer.getBool('enabled'), isTrue);
          expect(await observer.getDouble('scale'), 1.25);
          expect(await storage.getInt('position'), 42);
          await storage.remove('position');
          expect(await observer.containsKey('position'), isFalse);
          expect(await observer.containsKey('volume'), isTrue);
          await observer.clear();
          expect(await storage.getKeys(), isEmpty);
          expect(await onDisk('volume'), isNull);
        },
      );

      test(
        'a second failed write cannot displace confirmed settings',
        () async {
          open();
          final observer = KeyValueStore();
          await observer.setString('language', 'ja');
          await storage.commitString('volume', 'previous');
          await blocked(() async {
            await expectLater(
              storage.commitString('volume', 'first'),
              throwsA(isA<FileSystemException>()),
            );
            await observer.setInt('position', 42);
          });
          expect(await storage.getString('volume'), 'previous');
          await observer.setInt('position', 43);
          expect(await onDisk('volume'), 'previous');
          expect(await onDisk('language'), 'ja');
          expect(await storage.getInt('position'), 43);
        },
      );

      test('failed verification cannot undo a newer cache entry', () async {
        open();
        await storage.commitString('volume', 'previous');
        final reading = Completer<void>();
        final release = Completer<void>();
        readDirectory = () async {
          if (await onDisk('volume') != 'first') return root.path;
          reading.complete();
          await release.future;
          return root.path;
        };
        final failed = expectLater(
          storage.commitString('volume', 'first'),
          throwsA(isA<FileSystemException>()),
        );
        await reading.future;
        final other = plugin(path);
        const options = SharedPreferencesOptions();
        await other.setString('volume', 'newer', options);
        await other.setString('another', 'changed', options);
        release.complete();
        await failed;
        expect(await storage.getString('volume'), 'newer');
        expect(await onDisk('volume'), 'newer');
        expect(await onDisk('another'), 'changed');
      });

      test(
        'checks identical values and keeps later writes to both keys',
        () async {
          open();
          await storage.commitString('volume', 'previous');
          await blocked(
            () => expectLater(
              storage.commitString('volume', 'previous'),
              throwsA(isA<FileSystemException>()),
            ),
          );
          final reading = Completer<void>();
          final release = Completer<void>();
          readDirectory = () async {
            if (await onDisk('volume') != 'first') return root.path;
            reading.complete();
            await release.future;
            throw const FileSystemException('read denied');
          };
          final failed = expectLater(
            storage.commitString('volume', 'first'),
            throwsA(isA<FileSystemException>()),
          );
          await reading.future;
          final observer = KeyValueStore();
          expect(await observer.getString('volume'), 'previous');
          final next = observer.commitString('volume', 'second');
          final sibling = storage.setString('another', 'kept');
          readDirectory = path;
          release.complete();
          await failed;
          await next;
          await sibling;
          expect(await observer.getString('volume'), 'second');
          expect(await KeyValueStore().getString('volume'), 'second');
          expect(await storage.getString('volume'), 'second');
          expect(await onDisk('volume'), 'second');
          expect(await onDisk('another'), 'kept');
        },
      );
    });
  }
}
