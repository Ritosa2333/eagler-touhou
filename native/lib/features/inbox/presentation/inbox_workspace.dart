import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/inbox/presentation/announcement_list.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_pane.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_list.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/l10n/strings.dart';

class InboxWorkspace extends StatelessWidget {
  const InboxWorkspace({
    super.key,
    required this.highlights,
    required this.username,
    required this.onOpen,
    required this.onOpenAnnouncements,
    required this.onClose,
    required this.onBack,
    this.showAnnouncements = false,
  });

  final MessageHighlights highlights;
  final String? username;
  final ValueChanged<String> onOpen;
  final VoidCallback onOpenAnnouncements;
  final VoidCallback onClose;
  final VoidCallback onBack;
  final bool showAnnouncements;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final selection = showAnnouncements ? null : username;
    final signedIn = highlights.session.identity != null;
    return LayoutBuilder(
      builder: (context, constraints) => Material(
        key: const ValueKey('desktop mailbox'),
        color: colors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: BorderSide(color: colors.outlineVariant),
        ),
        clipBehavior: Clip.antiAlias,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              key: const ValueKey('message center contacts'),
              width: (constraints.maxWidth * .34).clamp(164.0, 250.0),
              child: Material(
                color: colors.surfaceContainerLow,
                child: Column(
                  children: [
                    _MessageHeading(onBack: onBack),
                    Expanded(
                      child: Inbox(
                        key: const ValueKey('desktop threads'),
                        highlights: highlights,
                        padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
                        selectedUsername: selection,
                        announcementsSelected: showAnnouncements,
                        onOpen: onOpen,
                        onOpenAnnouncements: onOpenAnnouncements,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            VerticalDivider(
              width: 1,
              thickness: 1,
              color: colors.outlineVariant,
            ),
            Expanded(
              child: SizedBox(
                key: const ValueKey('desktop conversation pane'),
                child: showAnnouncements
                    ? AnnouncementList(
                        key: ValueKey(highlights.session.identity?.username),
                        highlights: highlights,
                        padding: const EdgeInsets.fromLTRB(8, 8, 16, 16),
                      )
                    : selection == null
                    ? Center(
                        child: signedIn
                            ? Padding(
                                padding: const EdgeInsets.all(16),
                                child: Text(
                                  context.strings.chooseConversation,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                              )
                            : const SizedBox.shrink(),
                      )
                    : ConversationPane(
                        key: ValueKey(selection),
                        username: selection,
                        highlights: highlights,
                        onClose: onClose,
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MessageHeading extends StatelessWidget {
  const _MessageHeading({required this.onBack});

  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(18, 8, 8, 4),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 35),
        child: Row(
          children: [
            Expanded(
              child: Semantics(
                header: true,
                child: Text(
                  context.strings.messageCenter,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.titleLarge?.copyWith(
                    fontSize: 21,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
            IconButton(
              iconSize: 17,
              tooltip: MaterialLocalizations.of(context).backButtonTooltip,
              visualDensity: VisualDensity.compact,
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back),
            ),
          ],
        ),
      ),
    );
  }
}
