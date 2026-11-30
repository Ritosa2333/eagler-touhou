import 'app/app.dart';
import 'app/bootstrap.dart';
import 'features/library/presentation/book_state.dart';
import 'game_launcher.dart';
import 'game_preferences.dart';

export 'app/app.dart' show LauncherApp;

Future<void> main(List<String> arguments) => bootstrapLauncher(
  arguments,
  (data) => LauncherApp(
    book: BookState(data.games, data.favorites, history: data.history),
    lobby: BookState(data.games, data.favorites),
    preferences: data.preferences,
    launcher: const NativeGamePlaceholder(),
    initialLocation: data.initialLocation,
    lobbyDirectory: data.lobbyDirectory,
    gamePreferences: GamePreferenceStore(data.storage),
    accountApi: data.accountApi,
    storage: data.storage,
  ),
);
