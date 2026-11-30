import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'message_highlights.dart';
import '../../../l10n/strings.dart';

enum MessageSection {
  announcements('/announcements', LucideIcons.megaphone),
  inbox('/messages', LucideIcons.mail);

  const MessageSection(this.path, this.icon);
  final String path;
  final IconData icon;

  int unread(MessageHighlights highlights) => switch (this) {
    announcements => highlights.announcementUnread,
    inbox => highlights.inboxUnread ?? 0,
  };

  String label(LauncherStrings strings) => switch (this) {
    announcements => strings.announcements,
    inbox => strings.privateMessages,
  };
}

enum MessageEntryOrigin { inbox }
