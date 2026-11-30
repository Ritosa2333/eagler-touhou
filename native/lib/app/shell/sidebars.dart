import 'package:material_ui/material_ui.dart';

import '../../features/library/presentation/book_sidebar.dart';
import '../../features/library/presentation/book_state.dart';
import '../../features/lobby/presentation/lobby_directory.dart';
import '../../features/lobby/presentation/lobby_selection.dart';
import '../../launcher_navigation.dart';
import '../../lobby_page.dart';
import 'workspace_shell.dart';

Widget buildLauncherSidebars(
  BuildContext context,
  Uri address, {
  required BookState book,
  required BookState lobby,
  required LobbyDirectory directory,
  required LobbySelection selection,
}) {
  final width = bookSidebarWidth(context);
  final segments = address.pathSegments;
  final selected = segments.length >= 2 && segments.first == 'game'
      ? segments[1]
      : null;
  return SizedBox(
    width: width,
    child: LauncherBranches(
      key: const ValueKey('launcher sidebars'),
      index: workspaceIndex(address) == 1 ? 1 : 0,
      children: [
        BookSidebar(
          book: book,
          multiplayer: false,
          selectedGame: selected,
          width: width,
        ),
        MultiplayerBookSidebar(
          book: lobby,
          directory: directory,
          selection: selection,
          width: width,
        ),
      ],
    ),
  );
}
