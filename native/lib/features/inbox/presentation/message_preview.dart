import 'dart:async';

import 'package:collection/collection.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_entry.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/l10n/strings.dart';

class MessagePreview extends StatefulWidget {
  const MessagePreview({
    super.key,
    required this.section,
    required this.highlights,
    required this.isOpen,
    required this.viewAll,
  });

  final MessageSection section;
  final MessageHighlights highlights;
  final bool Function() isOpen;
  final VoidCallback viewAll;

  @override
  State<MessagePreview> createState() => _MessagePreviewState();
}

class _MessagePreviewState extends State<MessagePreview> {
  Future<PublicAnnouncement?>? _latest;

  @override
  void initState() {
    super.initState();
    if (widget.section == MessageSection.announcements) {
      _latest = _loadLatest();
    } else {
      widget.highlights.refreshInbox();
    }
  }

  Future<PublicAnnouncement?> _loadLatest() async {
    void markSeen(PublicAnnouncement? entry) {
      if (entry != null && mounted && widget.isOpen()) {
        unawaited(widget.highlights.markAnnouncementsSeen([entry]));
      }
    }

    markSeen(widget.highlights.latestAnnouncement);
    final current = await widget.highlights.announcements(refresh: true);
    final entry = current.items.firstOrNull;
    markSeen(entry);
    return entry;
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final theme = Theme.of(context);
    final announcements = widget.section == MessageSection.announcements;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Row(
            spacing: 8,
            children: [
              Expanded(
                child: Semantics(
                  header: true,
                  child: Text(
                    announcements
                        ? strings.latestAnnouncement
                        : strings.privateMessages,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
              TextButton(
                onPressed: widget.viewAll,
                style: TextButton.styleFrom(
                  minimumSize: const Size(0, 31),
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  foregroundColor: theme.colorScheme.onSurfaceVariant,
                ),
                child: Text(strings.viewAllMessages),
              ),
            ],
          ),
          if (announcements)
            FutureBuilder<PublicAnnouncement?>(
              initialData: widget.highlights.latestAnnouncement,
              future: _latest,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done &&
                    !snapshot.hasData) {
                  return const LinearProgressIndicator();
                }
                if (snapshot.hasError) {
                  return TextButton(
                    onPressed: () {
                      final request = _loadLatest();
                      setState(() {
                        _latest = request;
                      });
                    },
                    child: Text(strings.messageLoadRetry),
                  );
                }
                final entry = snapshot.data;
                if (entry == null) return Text(strings.noAnnouncements);
                return AnnouncementEntry(
                  key: ValueKey(entry.id),
                  api: widget.highlights.session.api,
                  entry: entry,
                  preview: true,
                );
              },
            )
          else
            ListenableBuilder(
              listenable: widget.highlights,
              builder: (context, _) {
                final unread = widget.highlights.inboxUnread;
                if (unread == null && widget.highlights.inboxFailed) {
                  return TextButton(
                    onPressed: widget.highlights.refreshInbox,
                    child: Text(strings.messageLoadRetry),
                  );
                }
                return Text(
                  unread == null
                      ? strings.openInbox
                      : strings.messageUnread(unread),
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                );
              },
            ),
        ],
      ),
    );
  }
}
