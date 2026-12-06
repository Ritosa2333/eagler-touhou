import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/app/launcher_navigation.dart';

List<NavigationDestination> _destinations(LauncherStrings strings) => [
  NavigationDestination(
    icon: const Icon(LucideIcons.gamepad2, size: 20),
    label: strings.singlePlayer,
  ),
  NavigationDestination(
    icon: const Icon(LucideIcons.usersRound, size: 20),
    label: strings.multiplayer,
  ),
  NavigationDestination(
    icon: const Icon(LucideIcons.house, size: 20),
    label: strings.home,
  ),
];

class RootTabs extends StatelessWidget {
  const RootTabs({super.key, required this.navigation});

  final StatefulNavigationShell navigation;

  @override
  Widget build(BuildContext context) {
    final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
    return Scaffold(
      backgroundColor: LauncherBackdrop.page(context),
      body: navigation,
      bottomNavigationBar: compact
          ? NavigationBar(
              animationDuration: MediaQuery.disableAnimationsOf(context)
                  ? Duration.zero
                  : null,
              selectedIndex: navigation.currentIndex,
              destinations: _destinations(context.strings),
              onDestinationSelected: (index) {
                if (index == navigation.currentIndex) return;
                FocusManager.instance.primaryFocus?.unfocus();
                navigation.goBranch(index, initialLocation: true);
              },
            )
          : null,
    );
  }
}
