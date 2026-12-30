import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/domain/game_launch_status.dart';
import 'package:touhouonline/shared/domain/game.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final catalog =
      jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
  for (final (id, solo) in [
    ('th08', false),
    ('th09', false),
    ('th09', true), // Both modes use the same executable.
    ('th10', false),
  ]) {
    final exit = solo ? 'solo exit' : 'room failure';
    test('$id can reopen a room with pipes still open after $exit', () async {
      final game = Game.fromJson(catalog.singleWhere((row) => row['id'] == id));
      final root = await Directory.systemTemp.createTemp('desktop-exit-');
      addTearDown(() => root.delete(recursive: true));
      final session = DesktopGameSession(root: root);
      final saves = game.files?.languageScoped == true
          ? Directory.fromUri(root.uri.resolve('chs/'))
          : root;
      final generation = 'ab' * 32;
      await _installHost(root, game, generation);

      Future<GameLaunchStatus> launch(int run) => session.launch(
        game: game,
        multiplayer: !solo || run == 2,
        dataPath: 'data',
        userDataPath: saves.path,
        preferences: {},
        keyboard: '',
        gamepads: const [],
        locale: 'en',
        roomStart: solo && run == 1
            ? null
            : {
                'run': run,
                'room': {'runtimeGeneration': generation},
              },
      );

      final port = NativeRoomPort();
      addTearDown(() => port.observe(null));
      final frames = <int>[];
      Future<bool> Function(String)? oldSend;
      Future<bool>? stale;
      port.observe((frame) async {
        frames.add(frame['run'] as int);
        if (frame['late'] == true) return;
        if (frame['run'] == 1) oldSend = NativeRoomPort.desktopSend!;
        if (frame['run'] == 2) stale = oldSend?.call('{}');
        await port.send({'type': frame['run'] == 1 ? 'first' : 'second'});
      });

      if (solo) {
        expect(await launch(1), GameLaunchStatus.started);
      } else {
        await expectLater(
          launch(1),
          throwsA(
            isA<PlatformException>()
                .having((error) => error.code, 'code', 'game_failed')
                .having((error) => error.details, 'exit code', 23),
          ),
        );
      }
      expect(NativeRoomPort.desktopSend, isNull);
      expect(await launch(2), GameLaunchStatus.started);
      expect(frames, [if (!solo) 1, 2]);
      if (!solo) expect(await stale, isFalse);
      expect(await File.fromUri(saves.uri.resolve('blocked')).exists(), isFalse);
      expect(NativeRoomPort.desktopSend, isNull);
    }, skip: !Platform.isLinux);
  }
}

Future<void> _installHost(Directory root, Game game, String generation) async {
  final profile = game.settings.runtime(true)!;
  final folder = Directory('${root.path}/native-runtime/${profile.product}');
  final path = 'bin/${profile.target}';
  final entry = File('${folder.path}/$path');
  await entry.create(recursive: true);
  await entry.writeAsString(r'''#!/bin/sh
wait_for() {
  i=0
  until test -f "$1"; do
    i=$((i+1)); test "$i" -lt 200 || return 1
    sleep .01
  done
}
case "$*" in
  *--launcher-room*)
    read -r launch || exit 10
    printf 'EAGLER_ROOM %s\n' "$launch"
    read -r command || exit 11
    code=23
    ;;
  *)
    if read -r launch; then exit 14; fi
    echo 'EAGLER_ROOM {"run":1,"late":true}'
    command=first
    code=0
    ;;
esac
case "$command" in
  *first*)
    # A helper inherited both output handles. Its owner has already exited
    # when it tries to announce the old run to the launcher.
    (
      wait_for reopened || touch blocked
      (echo 'EAGLER_ROOM {"run":1,"late":true}')
      touch finished
    ) &
    exit "$code"
    ;;
  *second*)
    touch reopened
    wait_for finished || exit 12
    ;;
  *) exit 13 ;;
esac
''');
  expect((await Process.run('chmod', ['+x', entry.path])).exitCode, 0);
  await File('${folder.path}/native-runtime.json').writeAsString(
    jsonEncode({
      'schema': 'eagler-touhou/native-runtime/1',
      'product': profile.product,
      'generation': generation,
      'variants': [
        {
          'target': Abi.current() == Abi.linuxArm64
              ? 'linux-arm64'
              : 'linux-x64',
          'entry': path,
          'files': [
            {
              'path': path,
              'bytes': await entry.length(),
              'sha256': sha256.convert(await entry.readAsBytes()).toString(),
            },
          ],
        },
      ],
    }),
  );
}
