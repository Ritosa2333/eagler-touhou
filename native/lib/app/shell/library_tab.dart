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
  return Scaffold(
    backgroundColor: LauncherBackdrop.page(context),
    appBar: mobileCatalogBar(
      context,
      book: book,
      highlights: highlights,
      shellKey: shellKey,
      barKey: const ValueKey('mobile library toolbar'),
    ),
    body: primaryPage(context, content),
  );
}

Widget buildLobbyTab(
  BuildContext context, {
  required BookState book,
  required MessageHighlights highlights,
  required GlobalKey<ScaffoldState> shellKey,
  required Widget page,
}) => Scaffold(
  backgroundColor: LauncherBackdrop.page(context),
  appBar: mobileCatalogBar(
    context,
    book: book,
    highlights: highlights,
    shellKey: shellKey,
    barKey: const ValueKey('mobile lobby toolbar'),
  ),
  body: primaryPage(context, page),
);

PreferredSizeWidget? mobileCatalogBar(
  BuildContext context, {
  required BookState book,
  required MessageHighlights highlights,
  required GlobalKey<ScaffoldState> shellKey,
  required Key barKey,
}) {
  if (MediaQuery.sizeOf(context).width > launcherCompactWidth) return null;
  return AppBar(
    key: barKey,
    toolbarHeight: 48,
    leadingWidth: 52,
    scrolledUnderElevation: 0,
    surfaceTintColor: Colors.transparent,
    foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant,
    backgroundColor: LauncherBackdrop.tint(
      context,
      BackgroundLayer.navigation,
      Theme.of(context).colorScheme.surfaceContainerLow,
    ),
    shape: Border(
      bottom: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
    ),
    leading: Align(
      alignment: AlignmentDirectional.centerEnd,
      child: IconButton(
        key: const ValueKey('catalog menu'),
        tooltip: MaterialLocalizations.of(context).openAppDrawerTooltip,
        onPressed: () {
          FocusManager.instance.primaryFocus?.unfocus();
          shellKey.currentState?.openDrawer();
        },
        icon: const Icon(LucideIcons.menu, size: 18),
      ),
    ),
    titleSpacing: 4,
    actionsPadding: const EdgeInsetsDirectional.only(end: 6),
    title: ListenableBuilder(
      listenable: book,
      builder: (_, _) => LibrarySearch(book: book, toolbar: true),
    ),
    actions: [MessageActions(highlights: highlights)],
  );
}
