import 'package:material_ui/material_ui.dart';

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
    required this.onClose,
  });

  final MessageHighlights highlights;
  final String? username;
  final ValueChanged<String> onOpen;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final selection = username;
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
              width: (constraints.maxWidth * .34).clamp(164.0, 250.0),
              child: Material(
                color: colors.surfaceContainerLow,
                child: Inbox(
                  key: const ValueKey('desktop threads'),
                  highlights: highlights,
                  padding: const EdgeInsets.all(8),
                  selectedUsername: selection,
                  onOpen: onOpen,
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
                child: selection == null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Text(
                            context.strings.chooseConversation,
                            textAlign: TextAlign.center,
                            style: TextStyle(color: colors.onSurfaceVariant),
                          ),
                        ),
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
