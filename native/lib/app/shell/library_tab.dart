import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/app/shell/workspace_shell.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/library/presentation/library_page.dart';
import 'package:touhouonline/features/library/presentation/library_search.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_actions.dart';

Widget buildLibraryTab(
  BuildContext context, {
  required BookState book,
  required MessageHighlights highlights,
  required GlobalKey<ScaffoldState> shellKey,
}) {
  final content = LibraryPage(book: book);
  final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
  return Scaffold(
    backgroundColor: LauncherBackdrop.page(context),
    appBar: compact
        ? AppBar(
            key: const ValueKey('mobile library toolbar'),
            toolbarHeight: 48,
            leadingWidth: 56,
            scrolledUnderElevation: 0,
            surfaceTintColor: Colors.transparent,
            foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant,
            backgroundColor: LauncherBackdrop.tint(
              context,
              BackgroundLayer.navigation,
              Theme.of(context).colorScheme.surfaceContainerLow,
            ),
            shape: Border(
              bottom: BorderSide(
                color: Theme.of(context).colorScheme.outlineVariant,
              ),
            ),
            leading: ActionIconTheme(
              data: ActionIconThemeData(
                drawerButtonIconBuilder: (_) =>
                    const Icon(LucideIcons.menu, size: 18),
              ),
              child: DrawerButton(
                onPressed: () {
                  FocusManager.instance.primaryFocus?.unfocus();
                  shellKey.currentState?.openDrawer();
                },
              ),
            ),
            titleSpacing: 4,
            actionsPadding: const EdgeInsetsDirectional.only(end: 6),
            title: ListenableBuilder(
              listenable: book,
              builder: (_, _) => LibrarySearch(book: book, toolbar: true),
            ),
            actions: [MessageActions(highlights: highlights)],
          )
        : null,
    body: primaryPage(context, content),
  );
}
