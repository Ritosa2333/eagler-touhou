import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/app/shell/launcher_settings_card.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/account/presentation/account_summary.dart';
import 'package:touhouonline/features/account/presentation/account_relationships.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';

class HomePage extends StatelessWidget {
  const HomePage({super.key, required this.preferences, required this.session});
  final AccountSession session;
  final LauncherPreferences preferences;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([preferences, session]),
    builder: (context, _) {
      final member = session.identity;
      final strings = context.strings;
      final theme = Theme.of(context);
      return ListView(
        key: const PageStorageKey('home settings'),
        padding: const EdgeInsets.all(16),
        children: [
          if (MediaQuery.sizeOf(context).width <= launcherCompactWidth)
            Padding(
              padding: const EdgeInsets.only(bottom: 20),
              child: Text(
                strings.home,
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: AccountSummary(session: session),
          ),
          if (member != null)
            AccountRelationships(
              key: ValueKey(member.username),
              session: session,
              username: member.username,
            ),
          const SizedBox(height: 24),
          LauncherSettingsCard(preferences: preferences, session: session),
          if (member != null)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () => signOutAccount(context, session),
                child: Text(strings.signOut),
              ),
            ),
        ],
      );
    },
  );
}
