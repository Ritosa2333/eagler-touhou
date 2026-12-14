import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_avatar.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/account/presentation/account_summary.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/account/presentation/profile_identity.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

class DesktopAccountButton extends StatelessWidget {
  const DesktopAccountButton({super.key, required this.session});

  final AccountSession session;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final member = session.identity;
      final menuController = MenuController();
      return MenuAnchor(
        animated: !MediaQuery.disableAnimationsOf(context),
        controller: menuController,
        menuChildren: [
          if (session.restoreStatus == AccountRestoreStatus.failed) ...[
            MenuItemButton(
              leadingIcon: const Icon(Icons.refresh),
              onPressed: session.restore,
              child: Text(context.strings.accountRestoreRetry),
            ),
            MenuItemButton(
              leadingIcon: const Icon(Icons.login),
              onPressed: () => openSiteLink(context, signInPath),
              child: Text(context.strings.signIn),
            ),
          ],
          if (member != null) ...[
            SizedBox(
              width: 272,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: AccountSummary(
                  session: session,
                  onProfile: () {
                    menuController.close();
                    openSiteLink(context, profilePath(member.username));
                  },
                ),
              ),
            ),
            MenuItemButton(
              leadingIcon: const Icon(Icons.home_outlined),
              onPressed: () =>
                  openSiteLink(context, profilePath(member.username)),
              child: Text(context.strings.profile),
            ),
            MenuItemButton(
              leadingIcon: const Icon(Icons.edit_outlined),
              onPressed: () =>
                  openSiteLink(context, profileEditPath(member.username)),
              child: Text(context.strings.editProfile),
            ),
            MenuItemButton(
              leadingIcon: const Icon(Icons.shield_outlined),
              onPressed: () => openSiteLink(
                context,
                '${profilePath(member.username)}#security',
              ),
              child: Text(context.strings.accountSettings),
            ),
            MenuItemButton(
              leadingIcon: const Icon(Icons.cloud_outlined),
              onPressed: () => context.push('/account/cloud-saves'),
              child: Text(context.strings.cloudSaves),
            ),
            const Divider(),
            MenuItemButton(
              leadingIcon: const Icon(Icons.logout),
              onPressed: () => signOutAccount(context, session),
              child: Text(context.strings.signOut),
            ),
          ],
        ],
        builder: (context, menu, _) {
          final avatar = AccountAvatar(
            api: session.api,
            username: member?.username,
            size: 28,
          );
          if (member == null) {
            if (session.restoreStatus == AccountRestoreStatus.checking) {
              return IconButton(
                tooltip: context.strings.accountChecking,
                onPressed: null,
                icon: const SizedBox.square(
                  dimension: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              );
            }
            if (session.restoreStatus == AccountRestoreStatus.failed) {
              return IconButton(
                tooltip: context.strings.accountRestoreRetry,
                onPressed: () => menu.isOpen ? menu.close() : menu.open(),
                icon: avatar,
              );
            }
            return IconButton(
              tooltip: context.strings.signIn,
              icon: const Icon(Icons.person_outline, size: 20),
              onPressed: () => openSiteLink(context, signInPath),
            );
          }
          return Tooltip(
            message: context.strings.account,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 144),
              child: TextButton(
                style: TextButton.styleFrom(
                  minimumSize: const Size(0, 32),
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  visualDensity: VisualDensity.standard,
                  foregroundColor: Theme.of(context).colorScheme.onSurface,
                ),
                onPressed: () => menu.isOpen ? menu.close() : menu.open(),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 6,
                  children: [
                    avatar,
                    Flexible(
                      child: Text(
                        member.name.isEmpty ? member.username : member.name,
                        overflow: TextOverflow.ellipsis,
                        maxLines: 1,
                      ),
                    ),
                    const Icon(Icons.expand_more, size: 16),
                  ],
                ),
              ),
            ),
          );
        },
      );
    },
  );
}
