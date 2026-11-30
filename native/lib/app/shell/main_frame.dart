import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/app/shell/workspace_shell.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/app/shell/desktop_masthead.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';

Widget buildMainFrame(
  BuildContext context,
  GoRouterState state,
  Widget child, {
  required LauncherPreferences preferences,
  required MessageHighlights highlights,
}) {
  final path = state.uri.path;
  final workspace =
      path == '/' ||
      path == '/home' ||
      path.startsWith('/game/') ||
      path.startsWith('/lobby');
  final message = MessageSection.values.any(
    (section) => path == section.path || path.startsWith('${section.path}/'),
  );
  final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
  return Scaffold(
    backgroundColor: LauncherBackdrop.page(context),
    appBar: compact
        ? null
        : DesktopMasthead(
            preferences: preferences,
            highlights: highlights,
            selectedIndex: workspace ? workspaceIndex(state.uri) : -1,
            onSelect: (index) {
              final next = const ['/', '/lobby', '/home'][index];
              if (path == next) return;
              FocusManager.instance.primaryFocus?.unfocus();
              context.go(next);
            },
            onLibrary: () {
              if (path == '/') return;
              FocusManager.instance.primaryFocus?.unfocus();
              context.go('/');
            },
            onOpenMessageSection: !message
                ? null
                : (next) {
                    if (next.path != path) context.replace(next.path);
                  },
          ),
    body: child,
  );
}
