import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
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

  test('Desktop volume recovery matches the launch and retries a failed save', () async {
    final root = await Directory.systemTemp.createTemp('native-music-');
    addTearDown(() => root.delete(recursive: true));
    final file = File('${root.path}/.eagler-volume.json');
    final saved = <Map<String, Object>>[];
    const baseline = {'bgmVolume': 75, 'sfxVolume': 80};
    Future<Map<String, int>> recover() => DesktopGameSession.recoverVolumes(
      file,
      baseline,
      true,
      (values) async => saved.add(values),
    );

    for (final invalid in [
      '{"global":0,"initial":75,"bgmVolume":50}',
      '{"global":1,"initial":70,"bgmVolume":50}',
      '{"global":1,"initial":75,"bgmVolume":101}',
      '{"global":1,"initial":75,"bgmVolume":75}',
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
      DesktopGameSession.recoverVolumes(
        file,
        baseline,
        true,
        (_) async => throw StateError('save'),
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
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    for (final (id, mp, product, target) in [
      ('th08', false, 'th08', 'th08'),
      ('th09', false, 'th09mp', 'th09'),
      ('th09', true, 'th09mp', 'th09'),
      ('th10', false, 'th10', 'th10'),
      ('th10', true, 'th10mp', 'th10-mp'),
      ('th11', false, 'th11', 'th11'),
      ('th11', true, 'th11mp', 'th11-mp'),
      ('th12', true, 'th12mp', 'th12-mp'),
      ('th15', true, 'th15mp', 'th15-mp'),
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
    expect(game('th08').settings.runtime(true), isNull);
    expect(arguments('th10', music: 'none'), contains('--no-music'));
  });

  test('Desktop touch follows the device default until explicitly set', () {
    for (final id in ['th08', 'th09', 'th10', 'th11', 'th12', 'th15']) {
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

  test('TH11, TH12 and TH15 rooms and replays are desktop only', () {
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    for (final id in ['th11', 'th12', 'th15']) {
      final settings = game(id).settings;
      for (final platform in [TargetPlatform.windows, TargetPlatform.linux]) {
        debugDefaultTargetPlatformOverride = platform;
        expect(settings.runtime(true)?.target, '$id-mp');
        final replay = arguments(id, multiplayer: true, replay: 'dir/x.rpy');
        expect(replay, containsAllInOrder([
          '--replay',
          Platform.isWindows ? r'dir\x.rpy' : 'dir/x.rpy',
        ]));
        expect(replay, isNot(contains('--launcher-room')));
        expect(replay, isNot(contains('--paced')));
        expect(replay.contains('--render-scale'), id == 'th15');
        expect(replay.contains('--full-music'), id == 'th12');
      }
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      expect(settings.runtime(true), isNull);
      expect(settings.runtime(false)?.target, id);
    }
  });

  test('Desktop touch uses the packaged runtime capability', () {
    expect(
      game('th10').settings.runtime(true)!.flags,
      contains('desktopTouch'),
    );
    expect(
      arguments('th10', multiplayer: true),
      isNot(contains('--touch-config')),
    );
    final args = arguments(
      'th10',
      multiplayer: true,
      touchConfig: '临时/布局.json',
    );
    expect(
      args,
      containsAllInOrder([
        '--touch-config',
        '临时${Platform.pathSeparator}布局.json',
        '--launcher-room',
      ]),
    );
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
        isFalse,
      );
    },
  );
}
