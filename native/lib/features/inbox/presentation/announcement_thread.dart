import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/l10n/strings.dart';

/// Pinned inbox row that opens the system announcement feed.
class AnnouncementThreadTile extends StatelessWidget {
  const AnnouncementThreadTile({
    super.key,
    required this.highlights,
    required this.onPressed,
    this.selected = false,
    this.embedded = false,
  });

  final MessageHighlights highlights;
  final VoidCallback onPressed;
  final bool selected;
  final bool embedded;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: highlights,
    builder: (context, _) {
      final strings = context.strings;
      final colors = Theme.of(context).colorScheme;
      final latest = highlights.latestAnnouncement?.body.replaceAll('\n', ' ');
      final unread = highlights.announcementUnread;
      final size = embedded ? 36.0 : 40.0;
      return ListTile(
        key: const ValueKey('announcement thread'),
        contentPadding: embedded
            ? const EdgeInsets.symmetric(horizontal: 8)
            : null,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
        selected: selected,
        selectedColor: colors.onSurface,
        selectedTileColor: colors.surfaceContainerHigh,
        leading: CircleAvatar(
          radius: size / 2,
          backgroundColor: colors.primary.withValues(alpha: .12),
          foregroundColor: colors.primary,
          child: Icon(LucideIcons.megaphone, size: size * .46),
        ),
        title: Text(
          strings.announcements,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        subtitle: Text(
          latest == null || latest.isEmpty ? strings.noAnnouncements : latest,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        trailing: unread > 0
            ? Semantics(
                label: strings.messageUnread(unread),
                excludeSemantics: true,
                child: Badge.count(
                  key: const ValueKey('announcement unread'),
                  count: unread,
                  backgroundColor: colors.primary.withValues(alpha: .16),
                  textColor: colors.primary,
                ),
              )
            : embedded
            ? null
            : const Icon(Icons.chevron_right),
        onTap: onPressed,
      );
    },
  );
}
