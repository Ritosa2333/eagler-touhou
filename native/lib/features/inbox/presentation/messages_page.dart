import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_list.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_page_view.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_list.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_workspace.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/features/inbox/presentation/message_sidebar.dart';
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

  void back(BuildContext context) {
    if (returnToInbox && peer != null) {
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
      canPop: !(returnToInbox && conversation != null),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && returnToInbox && conversation != null) {
          back(context);
        }
      },
      child: compact && conversation != null
          ? ConversationPageView(
              key: ValueKey(conversation),
              username: conversation,
              highlights: highlights,
              onBack: returnToInbox ? () => back(context) : null,
            )
          : DefaultTabController(
              length: MessageSection.values.length,
              initialIndex: section.index,
              animationDuration:
                  compact && !MediaQuery.disableAnimationsOf(context)
                  ? const Duration(milliseconds: 180)
                  : Duration.zero,
              child: MessagesLayout(page: this, compact: compact),
            ),
    );
  }
}

class MessagesLayout extends StatefulWidget {
  const MessagesLayout({super.key, required this.page, required this.compact});
  final MessagesPage page;
  final bool compact;

  @override
  State<MessagesLayout> createState() => _MessagesLayoutState();
}

class _MessagesLayoutState extends State<MessagesLayout> {
  TabController? _tabs;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final next = DefaultTabController.of(context);
    if (_tabs == next) return;
    _tabs?.removeListener(_setLocation);
    _tabs = next;
    next.addListener(_setLocation);
  }

  @override
  void didUpdateWidget(MessagesLayout oldWidget) {
    super.didUpdateWidget(oldWidget);
    final tab = _tabs!;
    final section = widget.page.section;
    if (oldWidget.page.section != section && tab.index != section.index) {
      tab.index = section.index;
    }
  }

  void _setLocation() {
    final tab = _tabs!;
    if (tab.indexIsChanging || ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    final section = MessageSection.values[tab.index];
    if (section != widget.page.section) context.replace(section.path);
  }

  @override
  void dispose() {
    _tabs?.removeListener(_setLocation);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final page = widget.page;
    final session = page.highlights.session;
    final strings = context.strings;
    final theme = Theme.of(context);
    final compact = widget.compact;
    final content = TabBarView(
      physics: compact ? null : const NeverScrollableScrollPhysics(),
      children: [
        ListenableBuilder(
          listenable: session,
          builder: (context, _) => AnnouncementList(
            key: ValueKey(session.identity?.username),
            highlights: page.highlights,
            padding: compact ? const EdgeInsets.all(16) : EdgeInsets.zero,
          ),
        ),
        ListenableBuilder(
          listenable: session,
          builder: (context, _) {
            final member = session.identity;
            return member == null
                ? MessageSignIn(
                    padding: compact
                        ? const EdgeInsets.all(16)
                        : EdgeInsets.zero,
                  )
                : compact
                ? Inbox(
                    key: ValueKey(member.username),
                    highlights: page.highlights,
                    padding: const EdgeInsets.all(16),
                  )
                : InboxWorkspace(
                    key: ValueKey(member.username),
                    highlights: page.highlights,
                    username: page.peer,
                    onOpen: (username) {
                      if (page.peer == username) return;
                      FocusManager.instance.primaryFocus?.unfocus();
                      context.replace(
                        messageThreadPath(username),
                        extra: MessageEntryOrigin.inbox,
                      );
                    },
                    onClose: () => context.replace(MessageSection.inbox.path),
                  );
          },
        ),
      ],
    );

    return Scaffold(
      backgroundColor: compact ? null : LauncherBackdrop.page(context),
      appBar: compact
          ? AppBar(
              toolbarHeight: 52,
              backgroundColor: theme.colorScheme.surface,
              titleSpacing: 8,
              title: Text(
                strings.messageCenter,
                style: theme.textTheme.titleMedium,
              ),
              leading: BackButton(
                onPressed: () => closeLauncherPage(context, '/'),
              ),
              bottom: TabBar(
                labelPadding: const EdgeInsets.symmetric(horizontal: 6),
                labelColor: theme.colorScheme.primary,
                unselectedLabelColor: theme.colorScheme.onSurfaceVariant,
                dividerColor: theme.colorScheme.outlineVariant,
                indicatorSize: TabBarIndicatorSize.tab,
                indicatorPadding: EdgeInsets.symmetric(
                  horizontal: (MediaQuery.sizeOf(context).width / 4 - 19).clamp(
                    0.0,
                    double.infinity,
                  ),
                ),
                indicator: UnderlineTabIndicator(
                  borderSide: BorderSide(
                    width: 2,
                    color: theme.colorScheme.primary,
                  ),
                ),
                tabs: [
                  for (final section in MessageSection.values)
                    Tab(
                      height: 42,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        spacing: 8,
                        children: [
                          Icon(section.icon, size: 17),
                          Flexible(
                            child: Text(
                              section.label(strings),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          ListenableBuilder(
                            listenable: page.highlights,
                            builder: (context, _) => SectionBadge(
                              count: section.unread(page.highlights),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            )
          : null,
      body: compact
          ? content
          : Align(
              alignment: Alignment.topCenter,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 58, 24, 40),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1030),
                  child: Row(
                    key: const ValueKey('message center body'),
                    children: [
                      SizedBox(
                        width: 220,
                        child: MessageSidebar(
                          tabs: _tabs!,
                          highlights: page.highlights,
                          onBack: () => page.back(context),
                        ),
                      ),
                      const SizedBox(width: 40),
                      Expanded(
                        child: Padding(
                          key: const ValueKey('message center content'),
                          padding: const EdgeInsets.only(top: 13),
                          child: content,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
    );
  }
}
