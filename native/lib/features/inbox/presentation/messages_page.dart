import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_list.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_page_view.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_list.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_workspace.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/features/inbox/presentation/message_sign_in.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';

class MessagesPage extends StatelessWidget {
  const MessagesPage({
    super.key,
    required this.highlights,
    required this.section,
    this.peer,
    this.returnToInbox = false,
  });

  final MessageHighlights highlights;
  final MessageSection section;
  final String? peer;
  final bool returnToInbox;

  bool get _nested =>
      returnToInbox &&
      (peer != null || section == MessageSection.announcements);

  void back(BuildContext context) {
    if (_nested) {
      context.replace(MessageSection.inbox.path);
    } else {
      closeLauncherPage(context, '/');
    }
  }

  @override
  Widget build(BuildContext context) {
    final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
    final conversation = peer;
    return PopScope(
      canPop: !_nested,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _nested) back(context);
      },
      child: compact && conversation != null
          ? ConversationPageView(
              key: ValueKey(conversation),
              username: conversation,
              highlights: highlights,
              onBack: returnToInbox ? () => back(context) : null,
            )
          : compact && section == MessageSection.announcements
          ? _AnnouncementPage(page: this)
          : MessagesLayout(page: this, compact: compact),
    );
  }
}

class _AnnouncementPage extends StatelessWidget {
  const _AnnouncementPage({required this.page});

  final MessagesPage page;

  @override
  Widget build(BuildContext context) {
    final session = page.highlights.session;
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 52,
        backgroundColor: Theme.of(context).colorScheme.surface,
        titleSpacing: 8,
        title: Text(
          context.strings.announcements,
          style: Theme.of(context).textTheme.titleMedium,
        ),
        leading: BackButton(onPressed: () => page.back(context)),
      ),
      body: ListenableBuilder(
        listenable: session,
        builder: (context, _) => AnnouncementList(
          key: ValueKey(session.identity?.username),
          highlights: page.highlights,
          padding: const EdgeInsets.all(16),
        ),
      ),
    );
  }
}

class MessagesLayout extends StatelessWidget {
  const MessagesLayout({super.key, required this.page, required this.compact});

  final MessagesPage page;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final session = page.highlights.session;
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final member = session.identity;
        final announcements = page.section == MessageSection.announcements;
        void openAnnouncements() {
          if (compact) {
            context.push(MessageSection.announcements.path);
          } else {
            context.replace(
              MessageSection.announcements.path,
              extra: MessageEntryOrigin.inbox,
            );
          }
        }

        void openThread(String username) {
          if (page.peer == username && !announcements) return;
          FocusManager.instance.primaryFocus?.unfocus();
          context.replace(
            messageThreadPath(username),
            extra: MessageEntryOrigin.inbox,
          );
        }

        if (compact) {
          return Scaffold(
            appBar: AppBar(
              toolbarHeight: 52,
              backgroundColor: Theme.of(context).colorScheme.surface,
              titleSpacing: 8,
              title: Text(
                context.strings.messageCenter,
                style: Theme.of(context).textTheme.titleMedium,
              ),
              leading: BackButton(onPressed: () => page.back(context)),
            ),
            body: Inbox(
              key: ValueKey(member?.username ?? 'guest'),
              highlights: page.highlights,
              padding: const EdgeInsets.all(16),
              onOpenAnnouncements: openAnnouncements,
            ),
          );
        }
        return Scaffold(
          backgroundColor: LauncherBackdrop.page(context),
          body: Align(
            alignment: Alignment.topCenter,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 58, 24, 40),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1030),
                child: SizedBox(
                  width: double.infinity,
                  height: double.infinity,
                  child: InboxWorkspace(
                    key: ValueKey(member?.username ?? 'guest'),
                    highlights: page.highlights,
                    username: announcements ? null : page.peer,
                    showAnnouncements: announcements,
                    onOpen: openThread,
                    onOpenAnnouncements: openAnnouncements,
                    onClose: () => context.replace(MessageSection.inbox.path),
                    onBack: () => page.back(context),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
