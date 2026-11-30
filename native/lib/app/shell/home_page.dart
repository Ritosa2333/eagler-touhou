import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/account/presentation/account_summary.dart';
import 'package:touhouonline/features/account/presentation/account_relationships.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_appearance.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_language.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/account/presentation/profile_identity.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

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
      const detailPadding = EdgeInsetsDirectional.fromSTEB(48, 0, 16, 0);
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
          Card(
            margin: EdgeInsets.zero,
            elevation: 0,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(color: theme.colorScheme.outlineVariant),
            ),
            color: LauncherBackdrop.tint(
              context,
              BackgroundLayer.panel,
              theme.colorScheme.surfaceContainerLow,
            ),
            clipBehavior: Clip.antiAlias,
            child: ListTileTheme.merge(
              minLeadingWidth: 20,
              horizontalTitleGap: 12,
              titleTextStyle: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
              child: Column(
                children: [
                  ExpansionTile(
                    key: const PageStorageKey('launcher-settings'),
                    splashColor: Colors.transparent,
                    shape: const Border(),
                    leading: const Icon(LucideIcons.settings2, size: 18),
                    title: Text(
                      strings.launcherSettings,
                      style: theme.textTheme.titleSmall,
                    ),
                    children: [
                      LauncherLanguageRow(
                        preferences: preferences,
                        contentPadding: detailPadding,
                      ),
                      const Divider(height: 1, indent: 48, endIndent: 16),
                      SwitchListTile(
                        contentPadding: detailPadding,
                        title: Text(strings.lessMotion),
                        value: preferences.lessMotion,
                        onChanged: preferences.setLessMotion,
                      ),
                    ],
                  ),
                  const Divider(height: 1),
                  ExpansionTile(
                    key: const PageStorageKey('theme-settings'),
                    splashColor: Colors.transparent,
                    shape: const Border(),
                    leading: const Icon(LucideIcons.palette, size: 18),
                    title: Text(
                      strings.themeSettings,
                      style: theme.textTheme.titleSmall,
                    ),
                    children: [
                      Padding(
                        padding: detailPadding,
                        child: LauncherThemeBaseRow(preferences: preferences),
                      ),
                      const Divider(height: 1, indent: 48, endIndent: 16),
                      ListTile(
                        contentPadding: detailPadding,
                        title: Text(strings.backgroundSettings),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => showBackgroundSettings(
                          context,
                          preferences,
                          includeTheme: false,
                        ),
                      ),
                    ],
                  ),
                  if (member != null) ...[
                    const Divider(height: 1),
                    ExpansionTile(
                      key: const PageStorageKey('account-settings'),
                      splashColor: Colors.transparent,
                      shape: const Border(),
                      leading: const Icon(LucideIcons.shieldCheck, size: 18),
                      title: Text(
                        strings.accountSettings,
                        style: theme.textTheme.titleSmall,
                      ),
                      children: [
                        ListTile(
                          contentPadding: detailPadding,
                          title: Text(strings.personalProfile),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => openSiteLink(
                            context,
                            profileEditPath(member.username),
                          ),
                        ),
                        const Divider(height: 1, indent: 48, endIndent: 16),
                        ListTile(
                          contentPadding: detailPadding,
                          title: Text(strings.accountSecurity),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => openSiteLink(
                            context,
                            '${profilePath(member.username)}#security',
                          ),
                        ),
                        const Divider(height: 1, indent: 48, endIndent: 16),
                        ListTile(
                          contentPadding: detailPadding,
                          title: Text(strings.cloudSaves),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => context.push('/account/cloud-saves'),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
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
