import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_locale.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/library/presentation/library_page.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/site/presentation/site_navigation.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

import '../test/app/widget_test.dart' as fixtures;
import 'capture_native_baseline_test.dart' show loadFonts, save;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final location = Platform.environment['TOUHOU_LANGUAGE_CAPTURE'];
  if (location == null) return;
  final output = Directory(location);

  setUpAll(() async {
    await output.create(recursive: true);
    await loadFonts(Directory(Platform.environment['TOUHOU_CAPTURE_FONTS']!));
  });

  for (final (name, width, height) in [
    ('desktop', 1440.0, 734.0),
    ('mobile', 390.0, 844.0),
    ('mobile-narrow', 320.0, 640.0),
  ]) {
    testWidgets('Compare selected language at $name', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = Size(width, height);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      SharedPreferencesAsyncPlatform.instance =
          InMemorySharedPreferencesAsync.empty();

      final games = (await tester.runAsync(Game.load))!;
      final preferences = LauncherPreferences(
        KeyValueStore(),
        ThemeMode.dark,
        true,
      );
      final painting = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: painting,
          child: fixtures.fixture(
            games: games,
            preferences: preferences,
            accountApi: fixtures.FixtureAccountApi(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final library = tester.element(find.byType(LibraryPage));
      await tester.runAsync(() async {
        for (final game in games) {
          if (game.artwork case final String cover) {
            await precacheImage(
              AssetImage('assets/book-covers/$cover'),
              library,
            );
          }
        }
      });
      await tester.pumpAndSettle();

      Future<void> openLanguages() async {
        final desktop = name == 'desktop';
        await tester.tap(
          desktop
              ? find.byKey(const ValueKey('masthead settings'))
              : find.byKey(const ValueKey('catalog menu')),
        );
        await tester.pumpAndSettle();
        if (!desktop) {
          final settings = find.byKey(const ValueKey('drawer settings'));
          await tester.scrollUntilVisible(
            settings,
            120,
            scrollable: find
                .descendant(
                  of: find.byType(SiteDrawer),
                  matching: find.byType(Scrollable),
                )
                .first,
          );
          await tester.pumpAndSettle();
          await tester.tap(settings);
          await tester.pumpAndSettle();
        }
        final entry = find.byType(LauncherSelect<LauncherLanguage>);
        await tester.ensureVisible(entry);
        await tester.pumpAndSettle();
        expect(entry.hitTestable(), findsOneWidget);
      }

      Future<void> choose(LauncherLanguage language) async {
        await tester.tap(find.byType(LauncherSelect<LauncherLanguage>));
        await tester.pumpAndSettle();
        await tester.tap(find.text(language.label).last);
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip(library.strings.close));
        await tester.pumpAndSettle();
        expect(preferences.language, language);
        expect(tester.takeException(), isNull);
      }

      if (name != 'desktop') {
        await tester.tap(find.text(library.strings.home));
        await tester.pumpAndSettle();
        await save(tester, painting, output, '$name-home-guest');
        expect(find.byType(LauncherSelect<LauncherLanguage>), findsOneWidget);
        await save(tester, painting, output, '$name-home-language');
        await tester.tap(find.text(library.strings.singlePlayer));
        await tester.pumpAndSettle();
      }
      await openLanguages();
      await save(tester, painting, output, '$name-interface-language');
      await choose(LauncherLanguage.english);
      await save(tester, painting, output, '$name-library-en');
      await openLanguages();
      await choose(LauncherLanguage.japanese);
      await save(tester, painting, output, '$name-library-ja');
    }, variant: TargetPlatformVariant.only(TargetPlatform.windows));
  }
}
