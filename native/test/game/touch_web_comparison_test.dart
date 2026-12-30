import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_locale.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_editor.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_geometry.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';

import '../../tools/capture_native_baseline_test.dart' show loadFonts, save;
import '../app/widget_test.dart' as launcher;

void main() {
  final output = Platform.environment['TOUHOU_TOUCH_COMPARISON'];
  late List<Game> games;
  setUpAll(() async {
    games = await Game.load();
    if (output != null) {
      Directory(output).createSync(recursive: true);
      await loadFonts();
    }
  });
  testWidgets('th10 preview uses the same safe area as the game surface', (
    tester,
  ) async {
    const size = Size(800, 360);
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    final prefs = GamePreferenceStore(KeyValueStore());
    final touch = await prefs.touch.load('th10');
    final template = touch.templates[Orientation.landscape]!;
    final oldProfile = responsiveTouchDefaults(
      template,
      size,
      const Rect.fromLTWH(8, 8, 784, 344),
    );
    await tester.pumpWidget(
      MediaQuery(
        data: const MediaQueryData(
          size: size,
          systemGestureInsets: EdgeInsets.fromLTRB(24, 36, 24, 32),
        ),
        child: Builder(
          builder: (context) {
            final safe = touchSafeArea(context, size);
            expect(safe, const Rect.fromLTWH(24, 36, 752, 292));
            final focus = touchControlRect(
              TouchControl.focus,
              size,
              safe,
              template,
              oldProfile,
            );
            expect(focus.left * 3, closeTo(202, 1));
            expect(focus.top * 3, 462);
            expect(focus.size, const Size(136, 56));
            return const SizedBox.shrink();
          },
        ),
      ),
    );
    expect(tester.takeException(), isNull);
  });
  for (final (id, size, language) in [
    for (final id in ['th08', 'th09', 'th10'])
      (id, const Size(800, 360), LauncherLanguage.simplifiedChinese),
    ('th10', const Size(360, 800), LauncherLanguage.english),
    ('th10', const Size(800, 360), LauncherLanguage.japanese),
    ('th10', const Size(640, 360), LauncherLanguage.simplifiedChinese),
  ]) {
    testWidgets('$id Web comparison ${size.width} ${language.name}', (
      tester,
    ) async {
      SharedPreferencesAsyncPlatform.instance =
          InMemorySharedPreferencesAsync.empty();
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = size;
      tester.view.display.size = size;
      tester.view.display.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      addTearDown(tester.view.display.reset);
      final game = games.singleWhere((game) => game.id == id);
      final storage = KeyValueStore(),
          prefs = GamePreferenceStore(KeyValueStore());
      await prefs.save(game, 'magnifierEnabled', true, multiplayer: false);
      for (final name in [
        'restartButtonEnabled',
        'thpracTouchControlsEnabled',
      ]) {
        await prefs.touch.setOption(game.id, name, true);
      }
      final strings = lookupLauncherStrings(language.locale);
      final boundary = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: boundary,
          child: launcher.fixture(
            games: [game],
            gamePreferences: prefs,
            preferences: LauncherPreferences(
              storage,
              ThemeMode.dark,
              true,
              language: language,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.pumpAndSettle();
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      await tap(find.byType(GameArtwork).first);
      final settings = find.widgetWithText(
        OutlinedButton,
        strings.gameSettings,
      );
      await tap(
        settings.evaluate().isEmpty
            ? find.byTooltip(strings.gameSettings)
            : settings,
      );
      await tap(find.text(strings.gameTouchSettings));
      await tap(find.text(strings.gameTouchLayout));
      expect(find.byType(TouchLayoutEditor), findsOneWidget);
      if (output != null) {
        await tester.runAsync(
          () => precacheImage(
            AssetImage('assets/book-covers/${game.artwork}'),
            tester.element(find.byType(TouchLayoutEditor)),
          ),
        );
        await tester.pumpAndSettle();
      }
      final controls = {
        for (final name in ['fire', 'focus', 'bomb', 'escape'])
          name: tester.getRect(find.byKey(ValueKey('touch-preview-$name'))),
      };
      final fire = controls['fire']!,
          focus = controls['focus']!,
          bomb = controls['bomb']!;
      expect(fire.size, const Size(64, 60));
      expect(focus.size, const Size(136, 56));
      expect(bomb.size, const Size(96, 96));
      if (size.width > size.height) {
        expect((fire.left - 56).abs(), lessThan(1));
        expect((fire.top - 84).abs(), lessThan(1));
        expect((focus.top - 152).abs(), lessThan(1));
        expect((bomb.top - 216).abs(), lessThan(1));
      }
      final prefix = id == 'th10' ? '' : '$id-';
      final name =
          '$prefix${language.locale.toLanguageTag()}-${size.width.toInt()}x${size.height.toInt()}';
      if (output != null) {
        await save(tester, boundary, Directory(output), '$name-editor');
        File('$output/$name-geometry.json').writeAsStringSync(
          jsonEncode({
            for (final entry in controls.entries)
              entry.key: {
                'x': entry.value.left,
                'y': entry.value.top,
                'width': entry.value.width,
                'height': entry.value.height,
              },
          }),
        );
      }
      // Save defaults through the real action before changing movement mode.
      await tap(find.widgetWithText(FilledButton, strings.touchEditorSave));
      expect((await prefs.touch.load(id)).layouts, isNotEmpty);
      await tap(find.text(strings.touchEditorUnlimited).last);
      await tap(
        find.widgetWithText(MenuItemButton, strings.touchEditorJoystick),
      );
      final stick = tester.getRect(
        find.byKey(const ValueKey('touch-preview-joystick')),
      );
      expect(stick.width, size.width <= 760 ? 112 : 128);
      expect(stick.left, size.width <= 760 ? 14 : 18);
      final bombButton = find.byKey(const ValueKey('touch-preview-bomb'));
      // Even a saved copy of the old defaults is a player's layout.
      expect(tester.getRect(bombButton), bomb);
      tester
          .state<ScrollableState>(
            find
                .descendant(
                  of: find.byKey(const PageStorageKey('touch-editor-fields')),
                  matching: find.byType(Scrollable),
                )
                .first,
          )
          .position
          .jumpTo(0);
      await tester.pumpAndSettle();
      if (output != null) {
        await save(tester, boundary, Directory(output), '$name-joystick');
      }
      await tap(
        find.widgetWithText(OutlinedButton, strings.touchEditorRestore),
      );
      await tap(find.widgetWithText(FilledButton, strings.touchEditorRestore));
      final resetBomb = tester.getRect(bombButton);
      expect(resetBomb.left, greaterThan(stick.right));
      if (output != null) {
        await save(tester, boundary, Directory(output), '$name-joystick-reset');
      }
      await tap(find.widgetWithText(FilledButton, strings.touchEditorSave));
      final restored = await prefs.touch.load(id);
      final direction = size.width > size.height
          ? Orientation.landscape
          : Orientation.portrait;
      expect(
        restored.layouts[direction]!.controls[TouchControl.bomb]!.position.dx,
        greaterThan(.5),
      );
      await tap(find.widgetWithText(OutlinedButton, strings.touchEditorExit));
      expect(find.byType(TouchLayoutEditor), findsNothing);
      expect(tester.takeException(), isNull);
    });
  }
}
