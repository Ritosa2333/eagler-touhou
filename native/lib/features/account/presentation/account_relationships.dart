import 'dart:async';

import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/account/domain/profile_data.dart';
import 'package:touhouonline/features/account/presentation/profile_identity.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

/// Read-only launcher shortcuts. The corresponding lists are maintained on web.
class AccountRelationships extends StatefulWidget {
  const AccountRelationships({
    super.key,
    required this.session,
    required this.username,
  });
  final AccountSession session;
  final String username;
  @override
  State<AccountRelationships> createState() => _AccountRelationshipsState();
}

class _AccountRelationshipsState extends State<AccountRelationships> {
  late Future<ProfileSocial> _read;
  String? _viewer;
  void _refresh() {
    _viewer = widget.session.identity?.username.toLowerCase();
    final read = widget.session.api.social(
      widget.username,
      signedIn: _viewer != null,
    );
    read.ignore();
    setState(() {
      _read = read;
    });
  }

  void _sessionChanged() {
    if (_viewer != widget.session.identity?.username.toLowerCase()) _refresh();
  }

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_sessionChanged);
    widget.session.socialRevision.addListener(_refresh);
    _refresh();
  }

  @override
  void dispose() {
    widget.session.removeListener(_sessionChanged);
    widget.session.socialRevision.removeListener(_refresh);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _read,
    builder: (context, snapshot) {
      final result = snapshot.data;
      if (result == null && snapshot.connectionState != ConnectionState.done) {
        return const SizedBox(height: 64);
      }
      final strings = context.strings;
      final theme = Theme.of(context);
      final numbers = NumberFormat.decimalPattern(strings.localeName);
      final counts = [
        result?.followingCount,
        result?.followerCount,
        result?.friendCount,
      ];
      final visible =
          result != null &&
          result.visible &&
          result.followingCount != null &&
          result.followerCount != null;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          if (snapshot.hasError)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                onPressed: _refresh,
                icon: const Icon(Icons.refresh),
                label: Text(strings.profileSocialRetry),
              ),
            ),
          if (visible)
            Row(
              children: [
                for (final (index, item) in ProfileList.values.indexed)
                  Expanded(
                    child: TextButton(
                      onPressed: () => openSiteLink(
                        context,
                        profileSocialPath(widget.username, item),
                      ),
                      child: Column(
                        spacing: 3,
                        children: [
                          Text(
                            counts[index] == null
                                ? '—'
                                : numbers.format(counts[index]),
                            style: theme.textTheme.titleMedium,
                          ),
                          Text(
                            switch (item) {
                              ProfileList.following => strings.profileFollowing,
                              ProfileList.followers => strings.profileFollowers,
                              ProfileList.friends => strings.friends,
                            },
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
        ],
      );
    },
  );
}
