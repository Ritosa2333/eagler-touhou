import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_web_page.dart';
import 'package:touhouonline/features/cloud_save/presentation/cloud_save_page.dart';
import 'package:touhouonline/core/platform/desktop_window.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/game/presentation/game_settings_page.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/features/inbox/presentation/messages_page.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_directory.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_selection.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/game/presentation/game_detail.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_page.dart';
import 'package:touhouonline/features/room/presentation/room_page.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';
import 'package:touhouonline/app/shell/home_page.dart';
import 'package:touhouonline/app/shell/library_tab.dart';
import 'package:touhouonline/app/shell/main_frame.dart';
import 'package:touhouonline/app/shell/root_tabs.dart';
import 'package:touhouonline/app/shell/sidebars.dart';
import 'package:touhouonline/app/shell/workspace_shell.dart';

/// Services and navigator keys shared by the launcher's route builders.
class LauncherRouterDeps {
  LauncherRouterDeps({
    required this.book,
    required this.lobby,
    required this.preferences,
    required this.gamePreferences,
    required this.resources,
    required this.gameFiles,
    required this.gameLaunch,
    required this.session,
    required this.highlights,
    required this.lobbyDirectory,
    required this.lobbySelection,
  });

  final BookState book;
  final BookState lobby;
  final LauncherPreferences preferences;
  final GamePreferenceStore gamePreferences;
  final GameResources resources;
  final GameUserFiles gameFiles;
  final GameLaunchService gameLaunch;
  final AccountSession session;
  final MessageHighlights highlights;
  final LobbyDirectory lobbyDirectory;
  final LobbySelection lobbySelection;

  final shellKey = GlobalKey<ScaffoldState>();
  final rootNavigator = GlobalKey<NavigatorState>();
  final mainNavigator = GlobalKey<NavigatorState>();
  final workspaceNavigator = GlobalKey<NavigatorState>();
  final exitGuards = LauncherExitGuards();
}

GoRouter createLauncherRouter(
  LauncherRouterDeps d, {
  String? initialLocation,
}) => GoRouter(
  navigatorKey: d.rootNavigator,
  initialLocation: initialLocation ?? '/',
  redirect: (_, state) =>
      launcherEntryLocation(
        state.uri,
        d.lobby.games,
        d.lobbyDirectory.origin,
      ) ??
      accountWebLocation(
        state.uri,
        bundledLanguage(d.preferences.language.locale),
      ) ??
      (state.uri.hasScheme || state.uri.hasAuthority ? '/' : null),
  routes: [
    GoRoute(
      path: accountWebPath,
      builder: (_, state) {
        final address = Uri.tryParse(state.uri.queryParameters['url'] ?? '');
        return DesktopWindowPage(
          child: AccountWebPage(
            session: d.session,
            address: address != null && isAccountSiteUrl(address)
                ? address
                : Uri.https('touhouonline.com', '/profile.html'),
          ),
        );
      },
    ),
    GoRoute(
      path: '/room/:id/:code',
      redirect: (_, state) => '/lobby${state.uri}',
    ),
    ShellRoute(
      navigatorKey: d.mainNavigator,
      builder: (context, state, child) => buildMainFrame(
        context,
        state,
        child,
        preferences: d.preferences,
        highlights: d.highlights,
      ),
      routes: [
        GoRoute(
          path: '/account/cloud-saves',
          onExit: (_, state) => d.exitGuards.allowExit(state.pageKey),
          builder: (_, state) {
            final game = state.uri.queryParameters['game'];
            return CloudSavePage(
              exitGuard: d.exitGuards.page(state.pageKey),
              session: d.session,
              games: d.book.games,
              files: d.gameFiles,
              preferences: d.gamePreferences,
              initialGame: d.book.games.any((entry) => entry.id == game)
                  ? game
                  : null,
            );
          },
        ),
        for (final section in MessageSection.values)
          GoRoute(
            path: section.path,
            builder: (_, state) => _messagePage(d, state, section),
          ),
        GoRoute(
          path: '/messages/:username',
          builder: (_, state) => _messagePage(
            d,
            state,
            MessageSection.inbox,
            peer: state.pathParameters['username'],
          ),
        ),
        ShellRoute(
          navigatorKey: d.workspaceNavigator,
          builder: (context, state, child) => WorkspaceShell(
            scaffoldKey: d.shellKey,
            sidebars: buildLauncherSidebars(
              context,
              state.uri,
              book: d.book,
              lobby: d.lobby,
              directory: d.lobbyDirectory,
              selection: d.lobbySelection,
            ),
            address: state.uri,
            highlights: d.highlights,
            preferences: d.preferences,
            child: child,
          ),
          routes: [
            StatefulShellRoute(
              pageBuilder: (context, state, navigation) =>
                  launcherGamePage(state, RootTabs(navigation: navigation)),
              navigatorContainerBuilder: (context, navigation, children) =>
                  LauncherBranches(
                    key: const ValueKey('launcher branches'),
                    index: navigation.currentIndex,
                    children: children,
                  ),
              branches: [
                StatefulShellBranch(
                  routes: [
                    GoRoute(
                      path: '/',
                      pageBuilder: (context, state) => launcherGamePage(
                        state,
                        buildLibraryTab(
                          context,
                          book: d.book,
                          highlights: d.highlights,
                          shellKey: d.shellKey,
                        ),
                      ),
                      routes: [_gameRoute(d)],
                    ),
                  ],
                ),
                StatefulShellBranch(
                  routes: [
                    GoRoute(
                      path: '/lobby',
                      pageBuilder: (context, state) => launcherGamePage(
                        state,
                        buildLobbyTab(
                          context,
                          book: d.lobby,
                          highlights: d.highlights,
                          shellKey: d.shellKey,
                          page: LobbyPage(
                            book: d.lobby,
                            directory: d.lobbyDirectory,
                            selection: d.lobbySelection,
                            session: d.session,
                            launcher: d.gameLaunch,
                          ),
                        ),
                      ),
                      routes: [
                        _gameRoute(d),
                        GoRoute(
                          path: 'room/:id/:code',
                          parentNavigatorKey: d.rootNavigator,
                          builder: (context, state) => _room(d, context, state),
                        ),
                        GoRoute(
                          path: 'invite-unavailable',
                          parentNavigatorKey: d.rootNavigator,
                          builder: (context, _) => _unavailableRoom(context),
                        ),
                      ],
                    ),
                  ],
                ),
                StatefulShellBranch(
                  routes: [
                    GoRoute(
                      path: '/home',
                      builder: (context, _) => primaryPage(
                        context,
                        HomePage(
                          preferences: d.preferences,
                          session: d.session,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
      ],
    ),
  ],
);

Widget _room(LauncherRouterDeps d, BuildContext context, GoRouterState state) {
  final id = state.pathParameters['id'];
  final code = state.pathParameters['code']!;
  final game = d.lobby.games
      .where((game) => game.multiplayer && game.id == id)
      .firstOrNull;
  if (game == null || !validRoomCode(code)) return _unavailableRoom(context);
  final extra = state.extra;
  final request =
      extra is RoomRequest && extra.game.id == id && extra.code == code
      ? extra
      : RoomRequest(
          game: game,
          code: code,
          watch: state.uri.queryParameters['watch'] == '1',
          autoSeat: state.uri.queryParameters['join'] == '1',
        );
  return DesktopWindowPage(
    child: RoomPage(
      key: ValueKey((id, code)),
      request: request,
      directory: d.lobbyDirectory,
      account: d.session,
      launcher: d.gameLaunch,
      preferences: d.preferences,
    ),
  );
}

Widget _unavailableRoom(BuildContext context) => DesktopWindowPage(
  child: Scaffold(
    appBar: AppBar(
      title: Text(context.strings.roomInviteUnavailable),
      leading: BackButton(
        onPressed: () => closeLauncherPage(context, '/lobby'),
      ),
    ),
    body: Center(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Text(context.strings.roomInviteUnavailableHint),
      ),
    ),
  ),
);

MessagesPage _messagePage(
  LauncherRouterDeps d,
  GoRouterState state,
  MessageSection section, {
  String? peer,
}) => MessagesPage(
  highlights: d.highlights,
  section: section,
  peer: peer,
  returnToInbox: state.extra == MessageEntryOrigin.inbox,
);

GoRoute _gameRoute(LauncherRouterDeps d) => GoRoute(
  path: 'game/:id',
  parentNavigatorKey: d.workspaceNavigator,
  pageBuilder: (_, state) =>
      launcherGamePage(state, _game(d, state, settings: false)),
  routes: [
    GoRoute(
      path: 'settings',
      parentNavigatorKey: d.workspaceNavigator,
      pageBuilder: (_, state) =>
          launcherGamePage(state, _game(d, state, settings: true)),
    ),
  ],
);

Widget _game(
  LauncherRouterDeps d,
  GoRouterState state, {
  required bool settings,
}) {
  final id = state.pathParameters['id'];
  final multiplayer = state.uri.path.startsWith('/lobby/');
  final book = multiplayer ? d.lobby : d.book;
  final game = book.games
      .where((game) => game.id == id && (!multiplayer || game.multiplayer))
      .firstOrNull;
  if (game == null) {
    return Builder(
      builder: (context) => SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: BackButton(
                onPressed: () =>
                    closeLauncherPage(context, multiplayer ? '/lobby' : '/'),
              ),
            ),
            Expanded(child: Center(child: Text(context.strings.gameNotFound))),
          ],
        ),
      ),
    );
  }
  final key = ValueKey((game.id, multiplayer));
  if (settings) {
    return SafeArea(
      top: false,
      child: GameSettingsPage(
        key: key,
        game: game,
        multiplayer: multiplayer,
        store: d.gamePreferences,
        files: d.gameFiles,
        launchService: d.gameLaunch,
        launcherPreferences: d.preferences,
      ),
    );
  }
  return SafeArea(
    top: false,
    child: GameDetail(
      key: key,
      book: book,
      game: game,
      multiplayer: multiplayer,
      launchService: d.gameLaunch,
      resources: d.resources,
      session: d.session,
    ),
  );
}
