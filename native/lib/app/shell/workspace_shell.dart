import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/app/shell/launcher_settings_card.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/site/presentation/site_navigation.dart';

int workspaceIndex(Uri address) => address.path.startsWith('/lobby')
    ? 1
    : address.path == '/home'
    ? 2
    : 0;

/// Keeps page content clear of display cutouts on compact layouts.
Widget primaryPage(BuildContext context, Widget child) {
  final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
  return SafeArea(
    top: false,
    bottom: false,
    left: compact,
    right: compact,
    child: child,
  );
}

class WorkspaceShell extends StatefulWidget {
  const WorkspaceShell({
    super.key,
    required this.scaffoldKey,
    required this.child,
    required this.sidebars,
    required this.address,
    required this.highlights,
    required this.preferences,
  });
  final GlobalKey<ScaffoldState> scaffoldKey;
  final Widget child;
  final Widget sidebars;
  final Uri address;
  final MessageHighlights highlights;
  final LauncherPreferences preferences;

  @override
  State<WorkspaceShell> createState() => _WorkspaceShellState();
}

class _WorkspaceShellState extends State<WorkspaceShell> {
  bool _sidebarsLoaded = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.sizeOf(context).width > launcherCompactWidth) {
      // Clear the open state before Scaffold removes the drawer.
      widget.scaffoldKey.currentState?.closeDrawer();
    }
  }

  @override
  Widget build(BuildContext context) {
    final WorkspaceShell(
      :scaffoldKey,
      :child,
      :sidebars,
      :address,
      :highlights,
      :preferences,
    ) = widget;
    final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
    final current = workspaceIndex(address);
    _sidebarsLoaded |= !compact && current <= 1;
    return Scaffold(
      key: scaffoldKey,
      backgroundColor: LauncherBackdrop.page(context),
      drawer: compact
          ? SiteDrawer(
              session: highlights.session,
              onSettings: () => showLauncherSettings(
                context,
                preferences: preferences,
                session: highlights.session,
              ),
            )
          : null,
      drawerEnableOpenDragGesture: compact && address.path == '/',
      body: SafeArea(
        bottom: !compact,
        child: ClipRect(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Offstage(
                offstage: compact || current > 1,
                child: ExcludeFocus(
                  excluding: compact || current > 1,
                  child: TickerMode(
                    enabled: !compact && current <= 1,
                    child: _sidebarsLoaded ? sidebars : const SizedBox.shrink(),
                  ),
                ),
              ),
              Offstage(
                offstage: compact || current > 1,
                child: const VerticalDivider(width: 1),
              ),
              Expanded(
                key: const ValueKey('launcher-branch-content'),
                child: child,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
