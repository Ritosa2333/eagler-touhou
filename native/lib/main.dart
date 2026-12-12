import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform;
import 'package:touhouonline/app/app.dart';
import 'package:touhouonline/app/bootstrap.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';

export 'package:touhouonline/app/app.dart' show LauncherApp;

Future<void> main(List<String> arguments) => bootstrapLauncher(
  arguments,
  (data) => LauncherApp(
    book: BookState(data.games, data.favorites, history: data.history),
    lobby: BookState(data.games, data.favorites),
    preferences: data.preferences,
    launcher: NativeGameRuntime(locale: () => data.preferences.language.tag),
    initialLocation: data.initialLocation,
    lobbyDirectory: data.lobbyDirectory,
    gamePreferences: GamePreferenceStore(
      data.storage,
      touchByDefault: defaultTargetPlatform == TargetPlatform.android,
    ),
    accountApi: data.accountApi,
    storage: data.storage,
  ),
);
