import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/account/presentation/account_summary.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/site/presentation/drawer_preload.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

const feedbackUrl =
    'https://github.com/Ritosa2333/eagler-touhou/issues/new/choose';

enum _SiteAction {
  firstUse(Icons.tips_and_updates_outlined, firstUsePath),
  faq(Icons.help_outline, faqPath),
  multiplayer(Icons.menu_book_outlined, multiplayerGuidePath),
  about(Icons.info_outline, aboutPath),
  feedback(Icons.rate_review_outlined),
  support(Icons.favorite_border);

  const _SiteAction(this.icon, [this.path]);

  String label(LauncherStrings strings) => switch (this) {
    firstUse => strings.firstUse,
    faq => strings.faq,
    multiplayer => strings.multiplayerGuide,
    about => strings.siteInformation,
    feedback => strings.feedback,
    support => strings.donate,
  };
  final IconData icon;
  final String? path;
}

const _drawerActions = <_SiteAction>[
  _SiteAction.faq,
  _SiteAction.multiplayer,
  _SiteAction.firstUse,
  _SiteAction.about,
  _SiteAction.feedback,
  _SiteAction.support,
];

void _activate(
  BuildContext context,
  _SiteAction action, {
  VoidCallback? close,
}) {
  if (close != null) {
    FocusManager.instance.primaryFocus?.unfocus();
    close();
  }
  switch (action) {
    case _SiteAction.support:
      openSiteLink(context, '/assets/donation.webp');
    case _SiteAction.feedback:
      openSiteLink(context, feedbackUrl);
    default:
      openSiteLink(context, action.path!);
  }
}

class SiteDrawer extends StatelessWidget {
  const SiteDrawer({
    super.key,
    required this.session,
    required this.onSettings,
  });

  final AccountSession session;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final strings = context.strings;
    final background = theme.colorScheme.surfaceContainer;
    void close() {
      FocusManager.instance.primaryFocus?.unfocus();
      Scaffold.of(context).closeDrawer();
    }

    Widget entry({
      required IconData icon,
      required String label,
      required VoidCallback onTap,
      Key? key,
    }) => ListTile(
      key: key,
      minTileHeight: 53,
      minLeadingWidth: 16,
      horizontalTitleGap: 16,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16),
      leading: Icon(icon, size: 16),
      title: Text(
        label,
        style: theme.textTheme.bodyMedium?.copyWith(
          fontSize: 15,
          fontWeight: FontWeight.w500,
        ),
      ),
      trailing: const Icon(Icons.chevron_right, size: 14),
      onTap: onTap,
    );

    return Drawer(
      width: math.min(292, MediaQuery.sizeOf(context).width - 32),
      backgroundColor: background,
      shape: BorderDirectional(
        end: BorderSide(color: theme.colorScheme.outlineVariant),
      ),
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 16, end: 10),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 68),
                child: Row(
                  children: [
                    Expanded(
                      child: Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: Image.asset(
                          theme.brightness == Brightness.dark
                              ? 'assets/launcher-wordmark-dark.png'
                              : 'assets/launcher-wordmark-light.png',
                          width: 112,
                          height: 32,
                          fit: BoxFit.contain,
                          semanticLabel: 'TouhouOnline',
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: strings.closeMenu,
                      icon: const Icon(Icons.close),
                      onPressed: close,
                    ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: LayoutBuilder(
                builder: (context, constraints) => SingleChildScrollView(
                  key: const PageStorageKey('site drawer'),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: constraints.maxHeight,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 3),
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(minHeight: 70),
                              child: Theme(
                                data: theme.copyWith(
                                  listTileTheme: theme.listTileTheme.copyWith(
                                    horizontalTitleGap: 10,
                                    titleTextStyle: theme.textTheme.titleLarge
                                        ?.copyWith(
                                          fontSize: 20,
                                          fontWeight: FontWeight.w400,
                                        ),
                                  ),
                                  textButtonTheme: TextButtonThemeData(
                                    style: theme.textButtonTheme.style
                                        ?.copyWith(
                                          padding: const WidgetStatePropertyAll(
                                            EdgeInsets.symmetric(horizontal: 4),
                                          ),
                                          minimumSize:
                                              const WidgetStatePropertyAll(
                                                Size(0, 44),
                                              ),
                                          textStyle: WidgetStatePropertyAll(
                                            theme.textTheme.bodyMedium
                                                ?.copyWith(fontSize: 14),
                                          ),
                                        ),
                                  ),
                                ),
                                child: AccountSummary(session: session),
                              ),
                            ),
                          ),
                          const DrawerPreload(),
                          Card.outlined(
                            margin: EdgeInsets.zero,
                            color: background,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                              side: BorderSide(
                                color: theme.colorScheme.outlineVariant,
                              ),
                            ),
                            clipBehavior: Clip.antiAlias,
                            child: Column(
                              children: [
                                for (final (index, action)
                                    in _drawerActions.indexed) ...[
                                  if (index > 0) const Divider(height: 1),
                                  entry(
                                    icon: action.icon,
                                    label: action.label(strings),
                                    onTap: () => _activate(
                                      context,
                                      action,
                                      close: close,
                                    ),
                                  ),
                                ],
                                const Divider(height: 1),
                                entry(
                                  key: const ValueKey('drawer settings'),
                                  icon: Icons.settings_outlined,
                                  label: strings.settings,
                                  onTap: () {
                                    final open = onSettings;
                                    close();
                                    open();
                                  },
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class DesktopSiteActions extends StatelessWidget {
  const DesktopSiteActions({super.key, required this.onSettings});

  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final linkStyle = TextButton.styleFrom(
      foregroundColor: colors.onSurfaceVariant,
      minimumSize: const Size(0, 32),
      padding: const EdgeInsets.symmetric(horizontal: 8),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      visualDensity: VisualDensity.standard,
      textStyle: theme.textTheme.labelLarge?.copyWith(
        fontSize: 14,
        fontWeight: FontWeight.w500,
      ),
    );
    final menuShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(8),
      side: BorderSide(color: colors.outlineVariant),
    );

    Widget link(String label, VoidCallback onPressed, {Key? key}) => TextButton(
      key: key,
      style: linkStyle,
      onPressed: onPressed,
      child: Text(label),
    );

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        MenuAnchor(
          alignmentOffset: const Offset(0, 8),
          useRootOverlay: true,
          animated: !MediaQuery.disableAnimationsOf(context),
          style: MenuStyle(
            backgroundColor: WidgetStatePropertyAll(colors.surfaceContainer),
            surfaceTintColor: const WidgetStatePropertyAll(Colors.transparent),
            elevation: const WidgetStatePropertyAll(3),
            padding: const WidgetStatePropertyAll(
              EdgeInsets.symmetric(vertical: 4),
            ),
            minimumSize: const WidgetStatePropertyAll(Size(220, 0)),
            maximumSize: const WidgetStatePropertyAll(
              Size(288, double.infinity),
            ),
            shape: WidgetStatePropertyAll(menuShape),
          ),
          menuChildren: [
            for (final action in const [
              _SiteAction.faq,
              _SiteAction.multiplayer,
              _SiteAction.firstUse,
            ])
              MenuItemButton(
                style: const ButtonStyle(
                  minimumSize: WidgetStatePropertyAll(Size(220, 36)),
                  padding: WidgetStatePropertyAll(
                    EdgeInsets.symmetric(horizontal: 12),
                  ),
                ),
                onPressed: () => _activate(context, action),
                child: Text(action.label(strings)),
              ),
          ],
          builder: (context, controller, _) => link(strings.help, () {
            if (controller.isOpen) {
              controller.close();
            } else {
              controller.open();
            }
          }),
        ),
        link(strings.feedback, () => openSiteLink(context, feedbackUrl)),
        link(strings.donate, () => _activate(context, _SiteAction.support)),
        link(
          strings.settings,
          onSettings,
          key: const ValueKey('masthead settings'),
        ),
      ],
    );
  }
}
