import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:wolt_modal_sheet/wolt_modal_sheet.dart';

import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/account/presentation/profile_identity.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_appearance.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_language.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';
import 'package:touhouonline/l10n/strings.dart';

const _detailPadding = EdgeInsetsDirectional.fromSTEB(48, 0, 16, 0);
const _githubUrl = 'https://github.com/YomotsuHisami/eagler-touhou';

Future<void> showLauncherSettings(
  BuildContext context, {
  required LauncherPreferences preferences,
  required AccountSession session,
}) async {
  final reduced = MediaQuery.disableAnimationsOf(context);
  final duration = reduced ? Duration.zero : const Duration(milliseconds: 210);
  await WoltModalSheet.show<void>(
    context: context,
    useRootNavigator: true,
    modalBarrierColor: Colors.black.withValues(alpha: .12),
    modalTypeBuilder: (context) =>
        MediaQuery.sizeOf(context).width <= launcherCompactWidth
        ? WoltBottomSheetType(
            transitionDuration: duration,
            reverseTransitionDuration: duration,
          )
        : WoltDialogType(
            transitionDuration: duration,
            reverseTransitionDuration: duration,
          ),
    pageListBuilder: (context) => [
      WoltModalSheetPage(
        isTopBarLayerAlwaysVisible: true,
        navBarHeight: 54,
        surfaceTintColor: Colors.transparent,
        topBarTitle: Builder(
          builder: (context) => Text(
            context.strings.settings,
            key: const ValueKey('launcher settings title'),
            style: Theme.of(context).textTheme.titleMedium
                ?.copyWith(fontWeight: FontWeight.w600),
          ),
        ),
        trailingNavBarWidget: Builder(
          builder: (context) => IconButton(
            tooltip: context.strings.close,
            onPressed: () => Navigator.of(context).pop(),
            icon: const Icon(Icons.close),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
          child: LauncherSettingsCard(
            preferences: preferences,
            session: session,
            embedBackground: true,
            includeSite: true,
            dismissOnOpen: true,
            storageScope: 'dialog',
          ),
        ),
      ),
    ],
  );
}

class LauncherSettingsCard extends StatelessWidget {
  const LauncherSettingsCard({
    super.key,
    required this.preferences,
    required this.session,
    this.embedBackground = false,
    this.includeSite = false,
    this.dismissOnOpen = false,
    this.storageScope = '',
  });

  final LauncherPreferences preferences;
  final AccountSession session;
  final bool embedBackground;
  final bool includeSite;
  final bool dismissOnOpen;
  final String storageScope;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([preferences, session]),
    builder: (context, _) {
      final member = session.identity;
      final strings = context.strings;
      final theme = Theme.of(context);
      return Card(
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
              _group(
                context,
                key: PageStorageKey(_storageKey('launcher-settings')),
                icon: LucideIcons.settings2,
                title: strings.launcherSettings,
                children: [
                  LauncherLanguageRow(
                    preferences: preferences,
                    contentPadding: _detailPadding,
                  ),
                  const Divider(height: 1, indent: 48, endIndent: 16),
                  SwitchListTile(
                    contentPadding: _detailPadding,
                    title: Text(strings.lessMotion),
                    value: preferences.lessMotion,
                    onChanged: preferences.setLessMotion,
                  ),
                ],
              ),
              const Divider(height: 1),
              _group(
                context,
                key: PageStorageKey(_storageKey('theme-settings')),
                icon: LucideIcons.palette,
                title: strings.themeSettings,
                children: [
                  Padding(
                    padding: _detailPadding,
                    child: LauncherThemeBaseRow(preferences: preferences),
                  ),
                  const Divider(height: 1, indent: 48, endIndent: 16),
                  if (embedBackground)
                    Padding(
                      padding: _detailPadding,
                      child: LauncherBackgroundEditor(
                        preferences: preferences,
                        includeTheme: false,
                        padding: const EdgeInsets.only(top: 12, bottom: 8),
                      ),
                    )
                  else
                    ListTile(
                      contentPadding: _detailPadding,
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
                _group(
                  context,
                  key: PageStorageKey(_storageKey('account-settings')),
                  icon: LucideIcons.shieldCheck,
                  title: strings.accountSettings,
                  children: [
                    _link(
                      context,
                      strings.personalProfile,
                      profileEditPath(member.username),
                    ),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    _link(
                      context,
                      strings.accountSecurity,
                      '${profilePath(member.username)}#security',
                    ),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    ListTile(
                      contentPadding: _detailPadding,
                      title: Text(strings.cloudSaves),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () =>
                          _open(context, '/account/cloud-saves', push: true),
                    ),
                  ],
                ),
              ],
              if (includeSite) ...[
                const Divider(height: 1),
                _group(
                  context,
                  key: PageStorageKey(_storageKey('site-settings')),
                  icon: LucideIcons.globe,
                  title: strings.site,
                  children: [
                    _link(context, strings.about, aboutPath),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    _link(context, strings.serviceStatus, uptimePath),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    _link(context, strings.terms, termsPath),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    _link(context, strings.privacy, privacyPath),
                    const Divider(height: 1, indent: 48, endIndent: 16),
                    _link(context, 'GitHub', _githubUrl),
                  ],
                ),
              ],
            ],
          ),
        ),
      );
    },
  );

  String _storageKey(String name) =>
      storageScope.isEmpty ? name : '$storageScope-$name';

  Widget _group(
    BuildContext context, {
    required Key key,
    required IconData icon,
    required String title,
    required List<Widget> children,
  }) {
    final theme = Theme.of(context);
    return ExpansionTile(
      key: key,
      initiallyExpanded: true,
      splashColor: Colors.transparent,
      shape: const Border(),
      leading: Icon(icon, size: 18),
      title: Text(title, style: theme.textTheme.titleSmall),
      children: children,
    );
  }

  Widget _link(BuildContext context, String label, String path) => ListTile(
    contentPadding: _detailPadding,
    title: Text(label),
    trailing: const Icon(Icons.chevron_right),
    onTap: () => _open(context, path),
  );

  void _open(BuildContext context, String path, {bool push = false}) {
    final router = GoRouter.of(context);
    final host = Navigator.of(context).context;
    if (dismissOnOpen) Navigator.of(context).pop();
    if (push) {
      router.push(path);
    } else {
      openSiteLink(host, path);
    }
  }
}
