import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/features/game/data/replay_manager.dart';
import 'package:touhouonline/features/game/presentation/game_files_panel.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';

Game _game(
  String id, {
  bool direct = true,
  bool mpDirect = false,
  bool supported = true,
  bool hasFiles = true,
}) {
  final replay = ReplayCatalog(
    namespace: id,
    prefix: id,
    filename: true,
    directory: id == 'th03' ? 'REPLAY' : 'replay',
    extensions: hasFiles ? ['${id}r'] : [],
  );
  NativeLaunchProfile profile(bool enabled) => NativeLaunchProfile(
    product: id,
    target: id,
    flags: {if (enabled) 'replayFile', 'replayFileName'},
    supportsReplay: supported,
    replayTiming: 'paced',
  );
  return Game(
    id: id,
    number: '',
    title: id,
    subtitle: '',
    category: BookCategory.pc98,
    nameOrder: 0,
    multiplayer: true,
    files: GameFilesCatalog(
      score: 'scores.dat',
      normal: replay,
      multiplayer: replay,
    ),
    settings: GameSettingsCatalog(
      nativeLaunch: {
        'single': profile(direct),
        'multiplayer': profile(mpDirect),
      },
    ),
  );
}

Future<void> _waitFor(WidgetTester tester, bool Function() done) async {
  await tester.runAsync(() async {
    final limit = DateTime.now().add(const Duration(seconds: 5));
    while (!done() && DateTime.now().isBefore(limit)) {
      await tester.pump(const Duration(milliseconds: 20));
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
  });
  expect(done(), isTrue);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'direct playback follows the selected runtime and preserves TH09',
    () async {
      final files = GameUserFiles();
      bool enabled(Game game, bool multiplayer) => files
          .workspace(game, multiplayer: multiplayer, language: 'jp')!
          .canPlayReplay;
      final catalog = await Game.load();
      final legacy = catalog.singleWhere((g) => g.id == 'th09');
      for (final mp in [false, true]) {
        expect(enabled(legacy, mp), isTrue);
        expect(enabled(_game('th03', mpDirect: true), mp), isTrue);
        expect(enabled(_game('th01'), mp), !mp);
        expect(enabled(_game('test', direct: false), mp), isFalse);
        expect(
          enabled(_game('test', mpDirect: true, supported: false), mp),
          isFalse,
        );
        expect(
          enabled(_game('test', mpDirect: true, hasFiles: false), mp),
          isFalse,
        );
      }
    },
  );

  testWidgets('file formats control the replay row without affecting saves', (
    tester,
  ) async {
    final root = Directory.systemTemp.createTempSync('files-');
    addTearDown(() => root.delete(recursive: true));
    for (final (game, showReplays) in [
      (_game('th01', hasFiles: false), false),
      (_game('th02', hasFiles: false), false),
      (_game('th03', mpDirect: true), true),
      (_game('th04', supported: false), true),
    ]) {
      String? saved;
      final workspace = GameUserFiles(
        appDirectory: () async => root,
        exporter: (_, file) async {
          saved = await file.readAsString();
          return true;
        },
      ).workspace(game, multiplayer: true, language: 'jp')!;
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: LauncherStrings.localizationsDelegates,
          supportedLocales: LauncherStrings.supportedLocales,
          home: Scaffold(
            body: GameFilesPanel(
              workspace: workspace,
              play: (_, _) async => null,
            ),
          ),
        ),
      );
      final strings = tester.element(find.byType(GameFilesPanel)).strings;
      expect(
        find.text(strings.gameReplay),
        showReplays ? findsOneWidget : findsNothing,
      );
      expect(find.text(strings.gameSave), findsOneWidget);
      if (!showReplays) {
        final file = File.fromUri(
          root.uri.resolve('game-user-data/${game.id}/scores.dat'),
        );
        file.parent.createSync(recursive: true);
        file.writeAsStringSync(game.id);
        await tester.tap(
          find.byKey(const ValueKey((GameUserFileKind.save, 0))),
        );
        await _waitFor(tester, () => saved != null);
        expect(saved, game.id);
        await tester.pumpAndSettle();
      }
    }
  });

  for (final direct in [true, false]) {
    testWidgets(
      'the shared manager offers a file action only when declared ($direct)',
      (tester) async {
        final root = Directory.systemTemp.createTempSync('watch-');
        addTearDown(() => root.delete(recursive: true));
        final file = File.fromUri(
          root.uri.resolve('game-user-data/th03/REPLAY/stage.th03r'),
        );
        file.parent.createSync(recursive: true);
        file.writeAsBytesSync([1, 2, 3]);
        final workspace = GameUserFiles(appDirectory: () async => root)
            .workspace(
              _game('th03', mpDirect: direct),
              multiplayer: true,
              language: 'jp',
            )!;
        File? watched;
        await tester.pumpWidget(
          MaterialApp(
            localizationsDelegates: LauncherStrings.localizationsDelegates,
            supportedLocales: LauncherStrings.supportedLocales,
            home: Scaffold(
              body: ReplayManagerDialog(
                workspace: workspace,
                play: (_, selected) async {
                  watched = selected;
                  return null;
                },
              ),
            ),
          ),
        );
        final strings = tester
            .element(find.byType(ReplayManagerDialog))
            .strings;
        final row = find.text('stage.th03r');
        await _waitFor(tester, () => row.evaluate().isNotEmpty);
        await tester.tap(find.byTooltip(strings.replayActions));
        await tester.pumpAndSettle();
        final action = find.text(strings.replayPlay);
        expect(action, direct ? findsOneWidget : findsNothing);
        expect(find.text(strings.replayMove), findsNothing);
        if (direct) {
          await tester.tap(action);
          await _waitFor(tester, () => watched != null);
          expect(watched!.uri, file.uri);
        } else {
          expect(watched, isNull);
        }
      },
    );
  }
}
