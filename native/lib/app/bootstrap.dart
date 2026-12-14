import 'package:touhouonline/core/storage/key_value_store.dart';

import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/library/presentation/game_favorites.dart';
import 'package:touhouonline/features/library/presentation/game_play_history.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/core/platform/desktop_window.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_rendering.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_directory.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';
import 'package:touhouonline/app/providers.dart';

/// Dependencies that are ready before the first widget frame.
class LauncherBootstrapData {
  const LauncherBootstrapData({
    required this.storage,
    required this.games,
    required this.favorites,
    required this.preferences,
    required this.history,
    required this.lobbyDirectory,
    required this.accountApi,
    required this.initialLocation,
  });

  final KeyValueStore storage;
  final List<Game> games;
  final GameFavorites favorites;
  final LauncherPreferences preferences;
  final GamePlayHistory history;
  final LobbyDirectory lobbyDirectory;
  final AccountApi accountApi;
  final String? initialLocation;
}

/// Loads process-wide services and mounts the app inside a provider scope.
Future<void> bootstrapLauncher(
  List<String> arguments,
  Widget Function(LauncherBootstrapData data) build,
) async {
  WidgetsFlutterBinding.ensureInitialized();
  if (defaultTargetPlatform == TargetPlatform.windows) {
    await const LauncherShaderWarmUp().execute();
  }
  await initializeDesktopWindow();

  final container = ProviderContainer();
  final storage = container.read(keyValueStoreProvider);
  final games = await Game.load();
  final favorites = await GameFavorites.load(storage);
  final preferences = await LauncherPreferences.load(storage);
  final history = await GamePlayHistory.load(storage);
  final directory = LobbyDirectory(games, preferences: storage);
  final link = arguments.length == 1 ? Uri.tryParse(arguments.single) : null;
  final initialLocation = link == null
      ? null
      : launcherEntryLocation(link, games, directory.origin) ??
            accountWebLocation(
              link,
              bundledLanguage(preferences.language.locale),
            );

  runApp(
    UncontrolledProviderScope(
      container: container,
      child: build(
        LauncherBootstrapData(
          storage: storage,
          games: games,
          favorites: favorites,
          preferences: preferences,
          history: history,
          lobbyDirectory: directory,
          accountApi: container.read(accountApiProvider),
          initialLocation: initialLocation,
        ),
      ),
    ),
  );
}
