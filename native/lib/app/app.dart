import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/core/platform/desktop_window.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_wallpaper.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_directory.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_selection.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/ui/launcher_fonts.dart';
import 'package:touhouonline/shared/ui/launcher_theme.dart';
import 'package:touhouonline/app/router.dart';
import 'package:touhouonline/app/shell/refresh_rate_reminder.dart';

class LauncherApp extends StatefulWidget {
  const LauncherApp({
    super.key,
    required this.book,
    required this.lobby,
    required this.preferences,
    required this.launcher,
    required this.gamePreferences,
    this.initialLocation,
    this.accountApi,
    this.gameResources,
    this.gameUserFiles,
    this.lobbyDirectory,
    this.storage,
  });
  final BookState book;
  final BookState lobby;
  final LauncherPreferences preferences;
  final GameLauncher launcher;
  final GamePreferenceStore gamePreferences;
  final String? initialLocation;
  final AccountApi? accountApi;
  final GameResources? gameResources;
  final GameUserFiles? gameUserFiles;
  final LobbyDirectory? lobbyDirectory;
  final KeyValueStore? storage;

  @override
  State<LauncherApp> createState() => _LauncherAppState();
}

class _LauncherAppState extends State<LauncherApp> {
  late final resources =
      widget.gameResources ?? GameResources(origin: lobbyDirectory.origin);
  late final gameFiles = widget.gameUserFiles ?? GameUserFiles();
  late final gameLaunch = GameLaunchService(
    widget.launcher,
    widget.gamePreferences,
    resources,
    gameFiles,
    history: widget.book.history,
  );
  late final session = AccountSession(widget.accountApi ?? AccountApi());
  late final highlights = MessageHighlights(
    session,
    widget.storage ?? KeyValueStore(),
  );
  late final lobbyDirectory =
      widget.lobbyDirectory ??
      LobbyDirectory(
        widget.lobby.games,
        preferences: widget.storage ?? KeyValueStore(),
      );
  late final lobbySelection = LobbySelection();
  RefreshRateReminder? _refreshReminder;

  @override
  void initState() {
    super.initState();
    if (defaultTargetPlatform == TargetPlatform.android) {
      _refreshReminder = RefreshRateReminder(
        _routerDeps.rootNavigator,
        widget.storage ?? KeyValueStore(),
      );
    }
    lobbySelection.addListener(_filterLobbyDirectory);
    unawaited(session.restore());
  }

  void _filterLobbyDirectory() {
    final ids = lobbySelection.value;
    lobbyDirectory.filterGame(ids.length == 1 ? ids.single : null);
  }

  final _wallpaperKey = GlobalKey();
  late final _routerDeps = LauncherRouterDeps(
    book: widget.book,
    lobby: widget.lobby,
    preferences: widget.preferences,
    gamePreferences: widget.gamePreferences,
    resources: resources,
    gameFiles: gameFiles,
    gameLaunch: gameLaunch,
    session: session,
    highlights: highlights,
    lobbyDirectory: lobbyDirectory,
    lobbySelection: lobbySelection,
  );
  late final router = createLauncherRouter(
    _routerDeps,
    initialLocation: widget.initialLocation,
  );

  @override
  void dispose() {
    _refreshReminder?.dispose();
    router.dispose();
    widget.gamePreferences.midi.dispose();
    lobbySelection.removeListener(_filterLobbyDirectory);
    lobbyDirectory.dispose();
    lobbySelection.dispose();
    highlights.dispose();
    session.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.preferences,
    builder: (context, _) => MaterialApp.router(
      title: 'TouhouOnline',
      debugShowCheckedModeBanner: false,
      themeMode: widget.preferences.theme,
      theme: _theme(Brightness.light),
      darkTheme: _theme(Brightness.dark),
      routerConfig: router,
      locale: widget.preferences.language.locale,
      supportedLocales: LauncherStrings.supportedLocales,
      localizationsDelegates: const [
        LauncherStrings.delegate,
        ...GlobalMaterialLocalizations.delegates,
      ],
      builder: (context, child) {
        final media = MediaQuery.of(context);
        final disableAnimations =
            media.disableAnimations || widget.preferences.lessMotion;
        Widget content = DesktopWindowFrame(
          child: LayoutBuilder(
            builder: (context, constraints) => LauncherBackdrop(
              background: widget.preferences.background,
              wallpaperKey: _wallpaperKey,
              wallpaperSize: constraints.biggest,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  LauncherWallpaper(key: _wallpaperKey),
                  child!,
                ],
              ),
            ),
          ),
        );
        if (disableAnimations) {
          content = ExpansionTileTheme(
            data: ExpansionTileTheme.of(context)
                .copyWith(expansionAnimationStyle: AnimationStyle.noAnimation),
            child: content,
          );
        }
        return MediaQuery(
          data: media.copyWith(disableAnimations: disableAnimations),
          child: content,
        );
      },
    ),
  );

  ThemeData _theme(Brightness brightness) {
    final fonts = launcherFonts(defaultTargetPlatform, [
      widget.preferences.language.locale,
      ...WidgetsBinding.instance.platformDispatcher.locales,
    ]);
    return launcherTheme(
      brightness: brightness,
      fonts: fonts,
      pageTransitions: LauncherPageTransitions(
        reduced: widget.preferences.lessMotion,
      ),
      navigationBarHeight: launcherBottomBarHeight,
    );
  }
}
