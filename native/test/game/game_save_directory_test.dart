import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/game_file_archive.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/shared/domain/game.dart';

void main() {
  final catalog =
      jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
  final game = Game.fromJson(
    catalog.singleWhere((entry) => entry['id'] == 'th10'),
  );

  for (final multiplayer in [false, true]) {
    for (final (language, folder) in [('lang_zh-hans', 'chs'), ('ja', 'jp')]) {
      group('TH10 $language (multiplayer $multiplayer)', () {
        late Directory root, current, nested;
        late File score, oldScore;
        late GameFileWorkspace workspace;
        final exports = <String>[];
        setUp(() async {
          exports.clear();
          root = await Directory.systemTemp.createTemp('th10-save-');
          addTearDown(() => root.delete(recursive: true));
          workspace = GameUserFiles(
            appDirectory: () async => root,
            exporter: (name, file) async {
              expect(name, 'scoreth10.dat');
              exports.add(await file.readAsString());
              return true;
            },
          ).workspace(game, multiplayer: multiplayer, language: language)!;
          final prefix = multiplayer ? 'savesth10-multiplayer' : 'savesth10';
          current = Directory.fromUri(
            root.uri.resolve('game-user-data/$prefix/$folder/'),
          );
          nested = Directory.fromUri(current.uri.resolve('jp/'));
          score = File.fromUri(current.uri.resolve('scoreth10.dat'));
          oldScore = File.fromUri(nested.uri.resolve('scoreth10.dat'));
        });

        test(
          'a new install uses one folder without writing on inspection',
          () async {
            expect((await workspace.directory()).uri, current.uri);
            expect(await workspace.exportSave(), isNull);
            expect(await current.exists(), isFalse);
          },
        );

        test(
          'a playable score in a single layer wins over an unused alias',
          () async {
            await nested.create(recursive: true);
            final alias = File.fromUri(current.uri.resolve('scoreth10c.dat'));
            await alias.writeAsString('keep');
            await oldScore.writeAsString('prior game');
            expect((await workspace.directory()).uri, nested.uri);
            expect(await workspace.exportSave(), isTrue);
            expect(exports, ['prior game']);
            expect(await score.exists(), isFalse);
            expect(await alias.readAsString(), 'keep');
            expect(await oldScore.readAsString(), 'prior game');
          },
        );

        test(
          'two different scores keep the original playable profile',
          () async {
            await nested.create(recursive: true);
            await score.writeAsString('outer');
            await oldScore.writeAsString('played');
            expect((await workspace.directory()).uri, nested.uri);
            expect(await workspace.exportSave(), isTrue);
            expect(exports, ['played']);
            expect(await score.readAsString(), 'outer');
          },
        );

        test(
          'an empty extra folder does not hide the selected score',
          () async {
            await nested.create(recursive: true);
            await score.writeAsString('current');
            expect((await workspace.directory()).uri, current.uri);
            expect(await workspace.exportSave(), isTrue);
            expect(exports, ['current']);
            expect(await oldScore.exists(), isFalse);
          },
        );

        test(
          'legacy replay and configuration survive a missing score',
          () async {
            final replay = File.fromUri(
              nested.uri.resolve('replay/th10_01.rpy'),
            );
            await replay.parent.create(recursive: true);
            await replay.writeAsString('recording');
            await File.fromUri(nested.uri.resolve('th10.cfg'))
                .writeAsString('settings');
            expect((await workspace.directory()).uri, nested.uri);
            expect(
              (await workspace.replays()).single.path,
              'replay/th10_01.rpy',
            );
            expect(await workspace.exportSave(), isNull);
          },
        );

        test(
          'a linked legacy directory cannot select unrelated saves',
          () async {
            await current.create(recursive: true);
            final outside = await Directory.fromUri(root.uri.resolve('other/'))
                .create();
            await Link.fromUri(current.uri.resolve('jp')).create(outside.path);
            await expectLater(
              workspace.directory(),
              throwsA(isA<GameFileError>()),
            );
          },
          skip: Platform.isWindows,
        );
      });
    }
  }
}
