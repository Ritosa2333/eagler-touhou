import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/library/presentation/game_play_history.dart';
import 'package:touhouonline/shared/domain/game.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'TH10 first frame belongs to this launch and does not release the process',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.linux;
      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      SharedPreferencesAsyncPlatform.instance =
          InMemorySharedPreferencesAsync.empty();
      final root = await Directory.systemTemp.createTemp('presentation-');
      addTearDown(() => root.delete(recursive: true));
      final entry = File('${root.path}/native-runtime/th10/bin/th10');
      await entry.create(recursive: true);
      await entry.writeAsString(_host);
      expect((await Process.run('chmod', ['+x', entry.path])).exitCode, 0);
      final catalog = jsonDecode(
        File('assets/game_catalog.json').readAsStringSync(),
      ) as List;
      final bytes = utf8.encode('archive fixture');
      final game = Game.fromJson({
        ...catalog.singleWhere((row) => row['id'] == 'th10') as Map,
        'data': {
          'name': 'th10.dat',
          'bytes': bytes.length,
          'sha256': sha256.convert(bytes).toString(),
        },
      });
      final resources = GameResources(appDirectory: () async => root);
      await resources.importData(game, (
        name: 'th10.dat',
        length: () async => bytes.length,
        read: () => Stream.value(bytes),
      ), progress: (_) {});
      final storage = KeyValueStore();
      final history = await GamePlayHistory.load(storage);
      final service = GameLaunchService(
        NativeGameRuntime(desktop: DesktopGameSession(root: root)),
        GamePreferenceStore(storage),
        resources,
        GameUserFiles(appDirectory: () async => root),
        history: history,
      );
      final frames = <String>[];
      final visible = Completer<void>();
      Future<GameLaunchStatus?> launch(String mode) async {
        await File('${entry.path}.mode').writeAsString(mode);
        return service.start(
          game,
          multiplayer: false,
          isActive: () => true,
          onFirstFrame: () {
            frames.add(mode);
            if (mode == 'play' && !visible.isCompleted) visible.complete();
          },
        );
      }

      await expectLater(
        launch('fail'),
        throwsA(
          isA<PlatformException>().having((e) => e.code, 'code', 'game_failed'),
        ),
      );
      expect(await launch('close'), GameLaunchStatus.cancelled);
      expect(await launch('stale'), GameLaunchStatus.cancelled);
      expect(frames, isEmpty);
      expect(history.lastPlayed(game.id), isNull);
      final playing = launch('play');
      await visible.future.timeout(const Duration(seconds: 5));
      expect(frames, ['play']);
      expect(history.lastPlayed(game.id), isNull);
      await expectLater(
        launch('overlap'),
        throwsA(
          isA<PlatformException>().having((e) => e.code, 'code', 'game_busy'),
        ),
      );
      await File('${entry.path}.quit').create();
      expect(await playing, GameLaunchStatus.started);
      expect(frames, ['play']);
      expect(history.lastPlayed(game.id), isNotNull);
      expect(await launch('fast'), GameLaunchStatus.started);
      expect(await launch('legacy'), GameLaunchStatus.started);
      expect(frames, ['play', 'fast']);
    },
    skip: !Platform.isLinux,
  );
}

const _host = r'''#!/bin/sh
set -eu
test "$EAGLER_PRESENT_RUN" = "$EAGLER_VOLUME_RUN"
wait_for() {
  attempts=0
  until test -f "$1"; do
    attempts=$((attempts + 1))
    test "$attempts" -lt 300 || exit 9
    sleep .01
  done
}
mode=$(cat "$0.mode")
test "$mode" != legacy || exit 0
prefix="EAGLER_PRESENT $EAGLER_PRESENT_RUN"
echo "$prefix first" # Out of order.
echo "$prefix open"
case "$mode" in
  fail) exit 23 ;;
  close)
    echo "$prefix" > "$0.old"
    # A helper inherits stdout and tries to report a frame after reopening.
    (wait_for "$0.reopened"; echo "$prefix first") &
    echo 'EAGLER_READY'
    echo "$prefix first extra"
    ;;
  stale)
    touch "$0.reopened"
    echo "$(cat "$0.old") first"
    ;;
  play)
    printf '%s first\r\n%s first\n' "$prefix" "$prefix"
    wait_for "$0.quit"
    ;;
  fast) echo "$prefix first" ;;
  *) exit 24 ;;
esac
''';
