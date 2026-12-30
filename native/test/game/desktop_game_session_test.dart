import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/desktop_runtime.dart';
import 'package:touhouonline/features/game/data/desktop_volume.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/domain/game_launch_status.dart';
import 'package:touhouonline/shared/domain/game.dart';

void main() {
  final catalog =
      jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
  Game game(String id) =>
      Game.fromJson(catalog.singleWhere((row) => row['id'] == id));

  List<String> arguments(
    String id, {
    bool multiplayer = false,
    String? replay,
    String? touchConfig,
    String music = 'ogg-full',
  }) => desktopGameArguments(
    game(id).settings.runtime(multiplayer)!,
    {
      'music': music,
      'alwaysHitbox': true,
      'vsyncEnabled': false,
      'thpracEnabled': false,
    },
    locale: 'ja-JP',
    archive: '游戏/data file.dat',
    save: 'saved',
    content: 'bin',
    replay: replay,
    touchConfig: touchConfig,
    room: multiplayer && replay == null,
  );

  for (final multiplayer in [false, true]) {
    test('TH10 uses the selected save directory (mp $multiplayer)', () {
      final title = game('th10');
      final profile = title.settings.runtime(multiplayer)!;
      for (final path in ['chs', 'jp', 'chs/jp', 'jp/jp']) {
        final directory = Directory('saves/$path/');
        final args = desktopGameArguments(
          profile,
          const {'language': 'lang_zh-hans'},
          locale: 'en-US',
          archive: 'data',
          save: directory.path,
          languageScoped: title.files!.languageScoped,
          content: 'content',
          replay: null,
          room: multiplayer,
        );
        final language = args.indexOf('--save-language');
        expect(language, isNonNegative);
        expect(args[language + 1], path.split('/').last);
        final root = args[args.indexOf('--save') + 1];
        final resolved = Directory(root).uri.resolve('${args[language + 1]}/');
        expect(resolved, directory.uri);
      }
      expect(
        arguments('th08', multiplayer: multiplayer),
        isNot(contains('--save-language')),
      );
    });
  }

  test('Desktop volume recovery matches the launch and retries a failed save', () async {
    final root = await Directory.systemTemp.createTemp('native-music-');
    addTearDown(() => root.delete(recursive: true));
    final file = File('${root.path}/.eagler-volume.json');
    final saved = <Map<String, Object>>[];
    const baseline = {'bgmVolume': 75, 'sfxVolume': 80};
    Future<Map<String, int>> recover() =>
        recoverVolumes(file, baseline, true, (values, _) async {
          if (values.isNotEmpty) saved.add(values);
          return {...baseline, ...values};
        });

    for (final invalid in [
      '{"global":0,"initial":75,"bgmVolume":50}',
      '{"global":1,"initial":70,"bgmVolume":50}',
      '{"global":1,"initial":75,"bgmVolume":101}',
      '{"global":1,"initial":75,"bgmVolume":75}',
      '{"global":1,"initial":75,"bgmVolume":50,"volumeRun":null}',
      '{"global":1,"initial":75,"bgmVolume":50,"volumeRun":12}',
      '{"global":1',
    ]) {
      await file.writeAsString(invalid);
      expect(await recover(), baseline);
      expect(await file.exists(), isFalse);
    }
    await file.writeAsBytes([0xff]);
    expect(await recover(), baseline);
    expect(saved, isEmpty);

    await file.writeAsString('{"global":1,"initial":75,"bgmVolume":0}');
    await expectLater(
      recoverVolumes(
        file,
        baseline,
        true,
        (_, _) async => throw StateError('save'),
      ),
      throwsStateError,
    );
    expect(await file.exists(), isTrue);
    expect(await recover(), {'bgmVolume': 0, 'sfxVolume': 80});
    expect(saved, [
      {'bgmVolume': 0},
    ]);
    expect(await file.exists(), isFalse);
    await file.writeAsString(
      '{"global":1,"initial":65,"initialSfx":80,"bgmVolume":10,"sfxVolume":0}',
    );
    expect(await recover(), {'bgmVolume': 75, 'sfxVolume': 0});
    expect(saved.last, {'sfxVolume': 0});
    await file.writeAsString(
      '{"global":1,"initial":75,"initialSfx":80,"bgmVolume":40,"sfxVolume":20}',
    );
    expect(await recover(), {'bgmVolume': 40, 'sfxVolume': 20});
    expect(saved.last, {'bgmVolume': 40, 'sfxVolume': 20});
  });

  test('Packaged executables match the product and mode', () {
    for (final (id, mp, product, target) in [
      ('th08', false, 'th08', 'th08'),
      ('th08', true, 'th08mp', 'th08-mp'),
      ('th09', false, 'th09mp', 'th09'),
      ('th09', true, 'th09mp', 'th09'),
      ('th10', false, 'th10', 'th10'),
      ('th10', true, 'th10mp', 'th10-mp'),
      ('th11', false, 'th11', 'th11'),
    ]) {
      final profile = game(id).settings.runtime(mp)!;
      expect((profile.product, profile.target), (product, target));
      final args = arguments(id, multiplayer: mp);
      expect(
        args,
        containsAll([
          Platform.isWindows ? r'游戏\data file.dat' : '游戏/data file.dat',
          '--always-hitbox',
          '--no-vsync',
        ]),
      );
      expect(args.contains('--launcher-room'), mp);
      expect(args.contains('--no-music'), isFalse);
      expect(args.contains('--ogg-full'), id == 'th08' || id == 'th10');
      expect(args.contains('--no-thprac'), !mp && id != 'th09');
    }
    expect(arguments('th10', music: 'none'), contains('--no-music'));
  });

  test('Desktop touch follows the device default until explicitly set', () {
    for (final id in ['th08', 'th10', 'th11', 'th12', 'th15']) {
      final title = game(id);
      expect(title.settings.runtime(false)!.flags, contains('desktopTouch'));
      for (final detected in [true, false]) {
        for (final manual in [null, true, false]) {
          final settings = GamePreferences.resolve(
            title,
            multiplayer: false,
            touchByDefault: detected,
            stored: {'touchEnabled': ?manual},
          );
          expect(settings.values['touchEnabled'], manual ?? detected);
        }
      }
    }
  });

  test('Desktop touch uses the packaged runtime capability', () {
    for (final mp in [false, true]) {
      expect(
        game('th10').settings.runtime(mp)!.flags,
        contains('desktopTouch'),
      );
      expect(
        arguments('th10', multiplayer: mp),
        isNot(contains('--touch-config')),
      );
      final args = arguments(
        'th10',
        multiplayer: mp,
        touchConfig: '临时/布局.json',
      );
      expect(
        args,
        containsAllInOrder([
          '--touch-config',
          '临时${Platform.pathSeparator}布局.json',
          if (mp) '--launcher-room',
        ]),
      );
    }
  });

  test('Music choices resolve to the supported launch flags', () {
    for (final (id, stored, resolved, flag) in [
      ('th10', 'ogg-full', 'ogg-full', '--ogg-full'),
      ('th12', 'ogg-full', 'ogg-full', '--full-music'),
      ('th12', 'ogg-stream', 'ogg-stream', null),
      ('th12', 'none', 'none', '--no-music'),
      ('th15', 'ogg-full', 'ogg-stream', null),
    ]) {
      final title = game(id);
      final modes = GamePreferences.musicModes(title, multiplayer: false);
      expect(modes.contains(stored), stored == resolved, reason: id);
      final settings = GamePreferences.resolve(
        title,
        multiplayer: false,
        stored: {'music': stored},
      );
      expect(settings.values['music'], resolved, reason: id);
      final args = desktopGameArguments(
        title.settings.runtime(false)!,
        settings.values,
        locale: 'en',
        archive: 'data.dat',
        save: 'saved',
        content: 'bin',
        replay: null,
        room: false,
      );
      const musicFlags = {'--ogg-full', '--full-music', '--no-music'};
      final expected = [?flag];
      expect(args.where(musicFlags.contains), expected, reason: id);
    }
  });

  test('embedded music follows the setting without an external directory', () {
    const profile = NativeLaunchProfile(
      product: 'th13',
      target: 'th13',
      flags: {'resourceComponents', 'embeddedMusic'},
    );
    for (final music in ['ogg-stream', 'none']) {
      final args = desktopGameArguments(
        profile,
        {'music': music},
        locale: 'ja',
        archive: 'game.dat',
        save: 'saved',
        content: 'bin',
        replay: null,
        room: false,
      );
      expect(args, isNot(contains('--music-dir')));
      expect(args.contains('--no-music'), music == 'none');
    }
  });

  test('th12 and th15 use their own replay and presentation options', () {
    const path = 'saved/replay/a.rpy';
    final th12 = arguments('th12', replay: path);
    final th15 = arguments('th15', replay: path);
    expect(th12, containsAllInOrder(['--replay', 'a.rpy']));
    expect(th15, containsAllInOrder([
      '--replay',
      Platform.isWindows ? r'saved\replay\a.rpy' : path,
    ]));
    expect(th12, contains('--full-music'));
    expect(th15, isNot(contains('--full-music')));
    for (final args in [th12, th15]) {
      expect(args, isNot(contains('--limit-presentation-to-60')));
      expect(args, isNot(contains('--paced')));
    }
  });

  test('Interactive replays use the correct clock and never open a room', () {
    for (final id in ['th08', 'th09', 'th10', 'th11']) {
      final args = arguments(
        id,
        replay: 'replay/a.rpy',
        multiplayer: id == 'th09',
      );
      expect(
        args,
        containsAllInOrder([
          '--replay',
          Platform.isWindows ? r'replay\a.rpy' : 'replay/a.rpy',
        ]),
      );
      expect(args.contains('--paced'), id == 'th10' || id == 'th11');
      expect(args.contains('--launcher-room'), isFalse);
    }
  });

  test(
    'room preparation checks the actual executable before running it',
    () async {
      final root = await Directory.systemTemp.createTemp('native-program-');
      addTearDown(() => root.delete(recursive: true));
      final session = DesktopGameSession(root: root);
      for (final id in ['th08', 'th09', 'th10']) {
        final title = game(id);
        final profile = title.settings.runtime(true)!;
        final folder = Directory(
          '${root.path}/native-runtime/${profile.product}',
        );
        final path = 'bin/${profile.target}';
        final entry = File('${folder.path}/$path');
        final marker = File('${folder.path}/started');
        final generation = 'ab' * 32;
        final program = "#!/bin/sh\ntouch '${marker.path}'\necho $generation\n";
        await entry.create(recursive: true);
        await entry.writeAsString(program);
        expect((await Process.run('chmod', ['+x', entry.path])).exitCode, 0);
        final target = Abi.current() == Abi.linuxArm64
            ? 'linux-arm64'
            : 'linux-x64';
        final file = {
          'path': path,
          'bytes': await entry.length(),
          'sha256': sha256.convert(await entry.readAsBytes()).toString(),
        };
        final build = File('${folder.path}/native-build.json');
        final runtime = File('${folder.path}/native-runtime.json');
        final receipt = {
          'schema': 'eagler-touhou/native-build/1',
          'product': profile.product,
          'target': target,
          'entry': path,
          ...file,
        };
        final variant = {
          'target': target,
          'entry': path,
          'files': [file],
        };
        final declaration = {
          'schema': 'eagler-touhou/native-runtime/1',
          'product': profile.product,
          'variants': [variant],
          'generation': 'cd' * 32,
          'compatibility': {
            'generation': generation,
            'buildWords': [1, 2, 3],
          },
        };

        Future<void> rejected() async {
          expect(await session.roomBuild(title), isNull);
          expect(await marker.exists(), isFalse);
        }

        await rejected();
        await build.writeAsString(
          jsonEncode({...receipt, 'target': 'windows-x64'}),
        );
        await rejected();
        expect(await session.installed(title, multiplayer: true), isNull);
        await build.writeAsString(jsonEncode(receipt));
        expect(await session.installed(title, multiplayer: true), isNotNull);
        await rejected();
        await entry.writeAsString(program.replaceAll('ab', 'ef'));
        expect(await session.installed(title, multiplayer: true), isNull);
        await rejected();
        await build.delete();
        await runtime.writeAsString(jsonEncode(declaration));
        await rejected();
        await entry.writeAsString(program);
        await runtime.writeAsString(
          jsonEncode({...declaration, 'product': 'th16'}),
        );
        await rejected();
        await runtime.writeAsString(
          jsonEncode({
            ...declaration,
            'variants': [variant, variant],
          }),
        );
        await rejected();
        for (final malformed in [
          {...declaration, 'generation': 'bad'},
          {
            ...declaration,
            'compatibility': {'generation': generation},
          },
          {
            ...declaration,
            'compatibility': {
              'generation': generation,
              'buildWords': [1, 2, 0x100000000],
            },
          },
        ]) {
          await runtime.writeAsString(jsonEncode(malformed));
          await rejected();
        }

        final room = File('${folder.path}/bin/native-room.json');
        const udp = '{"webRtc":false}';
        final bytes = utf8.encode(udp);
        final transport = {
          'path': 'bin/native-room.json',
          'bytes': bytes.length,
          'sha256': sha256.convert(bytes).toString(),
        };
        await runtime.writeAsString(
          jsonEncode({
            ...declaration,
            'variants': [
              {
                ...variant,
                'files': [file, transport],
              },
            ],
          }),
        );
        await rejected();
        await room.writeAsString('{"webRtc":true }');
        await rejected();
        await room.writeAsString(udp);
        expect((await session.roomBuild(title))?.webRtc, isFalse);
        await marker.delete();

        // A loose profile from a previous install cannot limit a legacy host.
        await runtime.writeAsString(jsonEncode(declaration));
        expect((await session.roomBuild(title))?.webRtc, isNull);
        await marker.delete();
        expect(
          await session.launch(
            game: title,
            multiplayer: true,
            dataPath: 'data',
            userDataPath: root.path,
            preferences: {},
            keyboard: '',
            gamepads: const [],
            locale: 'en',
            roomStart: {
              'room': {'runtimeGeneration': declaration['generation']!},
            },
          ),
          GameLaunchStatus.nativeRuntimeUnavailable,
        );
        expect(await marker.exists(), isFalse);
        expect((await session.roomBuild(title))?.generation, generation);
        expect(await marker.exists(), isTrue);
        final withoutCompatibility = {...declaration}..remove('compatibility');
        await runtime.writeAsString(jsonEncode(withoutCompatibility));
        await expectLater(
          session.roomBuild(title),
          throwsA(
            isA<PlatformException>().having(
              (error) => error.details['reason'],
              'reason',
              'generation_mismatch',
            ),
          ),
        );
      }
    },
    skip: !Platform.isLinux,
  );

  test(
    'a prepared desktop install cannot lose its identity or swap a library',
    () async {
      final root = await Directory.systemTemp.createTemp('desktop-library-');
      addTearDown(() => root.delete(recursive: true));
      final profile = game('th09').settings.runtime(false)!;
      final folder = Directory(
        '${root.path}/native-runtime/${profile.product}',
      );
      final path = 'bin/${profile.target}${Platform.isWindows ? '.exe' : ''}';
      final program = File('${folder.path}/$path');
      await program.create(recursive: true);
      await program.writeAsBytes([1]);
      final target = Abi.current().toString().replaceAll('_', '-');
      Future<DesktopRuntime?> read() =>
          DesktopRuntime.installed(root, game('th09'), multiplayer: false);

      // Older local builds have neither a release nor a runtime manifest.
      expect(await read(), isNotNull);
      await File('${folder.path}/release-manifest.json').writeAsString('{}');
      expect(await read(), isNull);

      final library = Platform.isWindows ? 'bin/SDL3.dll' : 'bin/libSDL3.so.0';
      final dependency = File('${folder.path}/$library');
      final runtime = File('${folder.path}/native-runtime.json');
      final payloads = {
        path: [1],
        library: [2, 3],
      };
      await runtime.writeAsString(
        jsonEncode({
          'schema': 'eagler-touhou/native-runtime/1',
          'product': profile.product,
          'generation': 'ab' * 32,
          'variants': [
            {
              'target': target,
              'entry': path,
              'files': [
                for (final entry in payloads.entries)
                  {
                    'path': entry.key,
                    'bytes': entry.value.length,
                    'sha256': sha256.convert(entry.value).toString(),
                  },
              ],
            },
          ],
        }),
      );
      expect(await read(), isNull);
      await dependency.writeAsBytes([3, 2]);
      expect(await read(), isNull);
      await dependency.writeAsBytes(payloads[library]!);
      expect(await read(), isNotNull);
    },
    skip: !Platform.isLinux && !Platform.isWindows,
  );

  test(
    'Missing or mismatched installs fail before starting the executable',
    () async {
      final root = await Directory.systemTemp.createTemp('native-session-');
      addTearDown(() => root.delete(recursive: true));
      final session = DesktopGameSession(root: root);
      final title = game('th09');
      expect(await session.roomBuild(title), isNull);
      final folder = Directory('${root.path}/native-runtime/th09mp');
      await Directory('${folder.path}/bin').create(recursive: true);
      final entry = 'bin/th09${Platform.isWindows ? '.exe' : ''}';
      await File('${folder.path}/$entry').writeAsString('x');
      await File('${folder.path}/native-build.json').writeAsString(
        jsonEncode({
          'schema': 'eagler-touhou/native-build/1',
          'product': 'th10mp',
          'entry': entry,
          'bytes': 1,
        }),
      );
      expect(
        await session.launch(
          game: title,
          multiplayer: true,
          dataPath: 'game.dat',
          userDataPath: root.path,
          preferences: {},
          keyboard: '',
          gamepads: const [],
          locale: 'en',
          roomStart: {},
        ),
        GameLaunchStatus.nativeRuntimeUnavailable,
      );
    },
  );
}
