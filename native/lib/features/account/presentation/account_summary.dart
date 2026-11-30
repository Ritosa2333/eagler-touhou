import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_avatar.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/account/domain/profile_data.dart';
import 'package:touhouonline/features/account/presentation/profile_identity.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

class AccountSummary extends StatelessWidget {
  const AccountSummary({
    super.key,
    required this.session,
    this.onProfile,
    this.beforeOpen,
  });

  final AccountSession session;
  final VoidCallback? onProfile;
  final VoidCallback? beforeOpen;

  void _open(BuildContext context, String path) {
    beforeOpen?.call();
    unawaited(openSiteLink(context, path));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final member = session.identity;
      if (member == null) {
        final strings = context.strings;
        return Row(
          spacing: 8,
          children: [
            AccountAvatar(api: session.api, username: null, size: 54),
            Expanded(
              child: session.restoreStatus == AccountRestoreStatus.checking
                  ? Text(strings.accountChecking)
                  : Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        TextButton(
                          onPressed: () => _open(context, signInPath),
                          child: Text(strings.signIn),
                        ),
                        const ExcludeSemantics(child: Text('/')),
                        TextButton(
                          onPressed: () => _open(context, registerPath),
                          child: Text(strings.register),
                        ),
                        if (session.restoreStatus ==
                            AccountRestoreStatus.failed)
                          IconButton(
                            tooltip: strings.accountRestoreRetry,
                            icon: const Icon(Icons.refresh, size: 18),
                            onPressed: session.restore,
                          ),
                      ],
                    ),
            ),
          ],
        );
      }
      return StreamBuilder<ProfileChange>(
        stream: session.api.profileChanges.where(
          (change) => change.username == member.username.toLowerCase(),
        ),
        builder: (_, _) => FutureBuilder<PublicProfile>(
          key: ValueKey(member.username),
          future: session.api.profile(member.username),
          builder: (context, snapshot) {
            final profile = snapshot.data;
            return ListTile(
              contentPadding: EdgeInsets.zero,
              leading: AccountAvatar(
                api: session.api,
                username: member.username,
                address: profile?.avatar,
                size: 54,
              ),
              title: Text(
                profile?.nickname ?? member.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: IdentityDetails(
                username: member.username,
                region: profile?.region ?? profile?.country,
              ),
              trailing: Icon(
                Icons.chevron_right,
                semanticLabel: context.strings.viewProfile,
              ),
              onTap:
                  onProfile ??
                  () => _open(context, profilePath(member.username)),
            );
          },
        ),
      );
    },
  );
}

Future<void> signOutAccount(
  BuildContext context,
  AccountSession session,
) async {
  try {
    await session.signOut();
  } catch (_) {
    if (!context.mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(context.strings.signOutFailed)));
  }
}
