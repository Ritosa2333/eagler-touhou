import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_avatar.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_thread.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_controller.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_sign_in.dart';
import 'package:touhouonline/features/inbox/presentation/messages_visibility.dart';
import 'package:touhouonline/l10n/strings.dart';

class Inbox extends StatefulWidget {
  const Inbox({
    super.key,
    required this.highlights,
    required this.padding,
    required this.onOpenAnnouncements,
    this.selectedUsername,
    this.announcementsSelected = false,
    this.onOpen,
  });

  final MessageHighlights highlights;
  AccountSession get session => highlights.session;
  final EdgeInsets padding;
  final String? selectedUsername;
  final bool announcementsSelected;
  final VoidCallback onOpenAnnouncements;
  final ValueChanged<String>? onOpen;

  @override
  State<Inbox> createState() => _InboxState();
}

class _InboxState extends State<Inbox> with AutomaticKeepAliveClientMixin {
  final search = TextEditingController();
  late final _controller = InboxController(
    widget.highlights,
    isVisible: () => messagesVisible(context),
  );

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    unawaited(_controller.load());
  }

  Future<void> open(String rawUsername) async {
    final username = _controller.validateUsername(rawUsername);
    if (username == null) return;
    final show = widget.onOpen;
    if (show != null) {
      show(username);
      return;
    }
    await context.push(messageThreadPath(username));
    if (mounted) await _controller.load();
  }

  @override
  void dispose() {
    _controller.dispose();
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return ListenableBuilder(
      listenable: _controller,
      builder: (context, _) {
        final colors = Theme.of(context).colorScheme;
        final embedded = widget.onOpen != null;
        final signedIn = widget.session.identity != null;
        return RefreshIndicator(
          onRefresh: _controller.load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: widget.padding,
            children: [
              AnnouncementThreadTile(
                highlights: widget.highlights,
                selected: widget.announcementsSelected,
                embedded: embedded,
                onPressed: widget.onOpenAnnouncements,
              ),
              if (!signedIn) const MessageSignIn(inline: true),
              if (signedIn && widget.onOpen != null)
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 12),
                  child: Semantics(
                    header: true,
                    child: Text(
                      context.strings.recentConversations,
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                  ),
                ),
              if (signedIn) ...[
                TextField(
                  controller: search,
                  onSubmitted: open,
                  autocorrect: false,
                  textInputAction: TextInputAction.search,
                  style: embedded
                      ? Theme.of(context).textTheme.bodyMedium
                      : null,
                  decoration: InputDecoration(
                    isDense: embedded,
                    contentPadding: embedded
                        ? const EdgeInsetsDirectional.fromSTEB(10, 8, 0, 8)
                        : null,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                    hintText: context.strings.messageUsername,
                    errorText: _controller.invalidUsername
                        ? context.strings.invalidMessageUsername
                        : null,
                    prefixIcon: embedded ? null : const Icon(Icons.search),
                    suffixIconConstraints: embedded
                        ? const BoxConstraints.tightFor(width: 36, height: 36)
                        : null,
                    suffixIcon: IconButton(
                      padding: embedded ? EdgeInsets.zero : null,
                      tooltip: context.strings.openConversation,
                      onPressed: () => open(search.text),
                      icon: const Icon(Icons.arrow_forward, size: 18),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (_controller.threads.isEmpty &&
                    !_controller.failed &&
                    !_controller.loading)
                  Center(child: Text(context.strings.noConversations)),
                for (final thread in _controller.threads)
                  ListTile(
                    key: ValueKey(thread.peer.username),
                    contentPadding: widget.onOpen == null
                        ? null
                        : const EdgeInsets.symmetric(horizontal: 8),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(6),
                    ),
                    horizontalTitleGap: embedded ? 8 : null,
                    selectedColor: colors.onSurface,
                    selected: widget.selectedUsername == thread.peer.username,
                    selectedTileColor: Theme.of(context)
                        .colorScheme
                        .surfaceContainerHigh,
                    leading: AccountAvatar(
                      api: widget.session.api,
                      username: thread.peer.username,
                      size: widget.onOpen != null ? 36 : 40,
                    ),
                    title: Text(
                      thread.peer.nickname,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    isThreeLine: true,
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '@${thread.peer.username}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        Text(
                          thread.lastMessage.body,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                    trailing: thread.unread > 0
                        ? Semantics(
                            label: context.strings.messageUnread(thread.unread),
                            excludeSemantics: true,
                            child: Badge.count(
                              count: thread.unread,
                              backgroundColor: colors.primary.withValues(
                                alpha: .16,
                              ),
                              textColor: colors.primary,
                            ),
                          )
                        : widget.onOpen != null
                        ? null
                        : const Icon(Icons.chevron_right),
                    onTap: () => open(thread.peer.username),
                  ),
                if (_controller.loading)
                  const Center(child: CircularProgressIndicator()),
                if (!_controller.loading &&
                    (_controller.failed || _controller.nextBefore != null))
                  Center(
                    child: TextButton(
                      onPressed: () => _controller.load(
                        more: _controller.failed
                            ? _controller.retryOlderThreads
                            : true,
                      ),
                      child: Text(
                        _controller.failed
                            ? context.strings.messageLoadRetry
                            : context.strings.loadMoreMessages,
                      ),
                    ),
                  ),
              ],
            ],
          ),
        );
      },
    );
  }
}
