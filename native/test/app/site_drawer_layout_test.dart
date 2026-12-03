import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_locale.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_language.dart';
import 'package:touhouonline/features/account/domain/profile_data.dart';
import 'package:touhouonline/features/site/presentation/site_navigation.dart';

import '../../tools/capture_native_baseline_test.dart' show loadFonts, save;
import 'widget_test.dart' as launcher;

import 'package:touhouonline/core/storage/key_value_store.dart';

class _DrawerApi extends launcher.FixtureAccountApi {
  _DrawerApi(this.member);
  final bool member;
  @override
  bool get canRestoreSession => member;
  @override
  Future<AccountIdentity?> restoreSession() async {
    signedIn = true;
    return (username: 'fixture', name: '测试玩家', expiresAt: null);
  }

  @override
  Future<PublicProfile> profile(String username, {bool fresh = false}) async =>
      PublicProfile(username: username, nickname: '测试玩家', country: 'CN');
}

void main() {
  final capture = Platform.environment['TOUHOU_DRAWER_CAPTURE'];
  late List<Game> games;
  setUpAll(() async {
    await loadFonts();
    games = await Game.load();
  });
  for (final (device, size, language) in [
    ('320-en', const Size(320, 640), LauncherLanguage.english),
    ('390-ja', const Size(390, 844), LauncherLanguage.japanese),
    ('390-zh', const Size(390, 844), LauncherLanguage.simplifiedChinese),
  ]) {
    for (final light in [false, true]) {
      for (final member in [false, true]) {
        for (final scale in [1.0, 2.0]) {
          final name =
              '$device-${light ? 'light' : 'dark'}-'
              '${member ? 'member' : 'guest'}-${scale.toInt()}';
          testWidgets('drawer layout and return | $name', (tester) async {
            debugDefaultTargetPlatformOverride = TargetPlatform.windows;
            addTearDown(() => debugDefaultTargetPlatformOverride = null);
            tester.view.devicePixelRatio = 1;
            tester.view.physicalSize = size;
            addTearDown(tester.view.resetDevicePixelRatio);
            addTearDown(tester.view.resetPhysicalSize);
            tester.platformDispatcher.textScaleFactorTestValue = scale;
            addTearDown(
              tester.platformDispatcher.clearTextScaleFactorTestValue,
            );
            SharedPreferencesAsyncPlatform.instance =
                InMemorySharedPreferencesAsync.empty();
            final prefs = LauncherPreferences(
              KeyValueStore(),
              light ? ThemeMode.light : ThemeMode.dark,
              true,
              language: language,
            );
            final launched = <Uri>[];
            const channel = MethodChannel('plugins.flutter.io/url_launcher');
            final messenger = tester.binding.defaultBinaryMessenger;
            messenger.setMockMethodCallHandler(channel, (call) async {
              launched.add(Uri.parse((call.arguments as Map)['url'] as String));
              return true;
            });
            addTearDown(
              () => messenger.setMockMethodCallHandler(channel, null),
            );
            final strings = lookupLauncherStrings(language.locale);
            final boundary = GlobalKey();
            await tester.pumpWidget(
              RepaintBoundary(
                key: boundary,
                child: launcher.fixture(
                  games: games,
                  accountApi: _DrawerApi(member),
                  preferences: prefs,
                ),
              ),
            );
            await tester.pumpAndSettle();
            await tester.runAsync(() async {
              final context = tester.element(find.byType(SearchBar));
              await precacheImage(
                AssetImage(
                  'assets/launcher-wordmark-'
                  '${light ? 'light' : 'dark'}.png',
                ),
                context,
              );
            });
            final search = find.byType(SearchBar);
            await tester.enterText(search, 'th06');
            await tester.testTextInput.receiveAction(TextInputAction.done);
            await tester.tap(find.byKey(const ValueKey('catalog menu')));
            await tester.pumpAndSettle();
            final drawer = find.byType(SiteDrawer);
            final box = tester.getRect(
              find.descendant(of: drawer, matching: find.byType(Drawer)),
            );
            final faq = find.descendant(
              of: drawer,
              matching: find.text(strings.faq),
            );
            final textBox = tester.getRect(faq);
            if (capture != null) {
              await save(tester, boundary, Directory(capture), '$name-main');
              File('$capture/$name.json').writeAsStringSync(
                jsonEncode({
                  'drawer': [box.left, box.top, box.width, box.height],
                  'faq': [
                    textBox.left,
                    textBox.top,
                    textBox.width,
                    textBox.height,
                  ],
                }),
              );
            }
            for (final label in [
              strings.multiplayerGuide,
              strings.firstUse,
              strings.siteInformation,
              strings.feedback,
              strings.donate,
            ]) {
              expect(
                find.descendant(of: drawer, matching: find.text(label)),
                findsOneWidget,
              );
            }
            expect(
              find.descendant(of: drawer, matching: find.text(strings.help)),
              findsNothing,
            );
            expect(
              find.descendant(of: drawer, matching: find.text(strings.site)),
              findsNothing,
            );
            expect(
              find.descendant(
                of: drawer,
                matching: find.text(strings.settings),
              ),
              findsOneWidget,
            );
            final settings = find.byKey(const ValueKey('drawer settings'));
            await tester.scrollUntilVisible(
              settings,
              80,
              scrollable: find
                  .descendant(of: drawer, matching: find.byType(Scrollable))
                  .first,
            );
            await tester.pumpAndSettle();
            await tester.tap(settings);
            await tester.pumpAndSettle();
            expect(find.byType(LauncherLanguageRow), findsOneWidget);
            if (capture != null) {
              await save(
                tester,
                boundary,
                Directory(capture),
                '$name-language',
              );
            }
            await tester.binding.handlePopRoute();
            await tester.pumpAndSettle();
            expect(find.byType(LauncherLanguageRow), findsNothing);
            if (scale == 1) {
              await tester.tap(find.byKey(const ValueKey('catalog menu')));
              await tester.pumpAndSettle();
              await tester.tap(
                find.descendant(
                  of: find.byType(SiteDrawer),
                  matching: find.text(strings.siteInformation),
                ),
              );
              await tester.pumpAndSettle();
              expect(launched.single.path, '/about.html');
              expect(launched.single.host, 'touhouonline.com');
              expect(
                launched.single.queryParameters['lang'],
                bundledLanguage(language.locale),
              );
              final router = GoRouter.of(
                tester.element(find.byType(Scaffold).last),
              );
              expect(router.state.uri.path, '/');
              expect(tester.widget<SearchBar>(search).controller!.text, 'th06');
              await tester.tap(find.byKey(const ValueKey('catalog menu')));
              await tester.pumpAndSettle();
              expect(
                find.descendant(
                  of: find.byType(SiteDrawer),
                  matching: find.text(strings.terms),
                ),
                findsNothing,
              );
              await tester.tap(find.byTooltip(strings.closeMenu));
              await tester.pumpAndSettle();
            }
            expect(tester.widget<SearchBar>(search).controller!.text, 'th06');
            expect(tester.takeException(), isNull);
            expect(box.width, math.min(292, size.width - 32));
            expect(textBox.left, closeTo(64, .5));
          });
        }
      }
    }
  }
}
