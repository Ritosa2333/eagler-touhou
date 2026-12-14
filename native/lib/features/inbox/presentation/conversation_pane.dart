import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:super_sliver_list/super_sliver_list.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_avatar.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_controller.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/messages_visibility.dart';
import 'package:touhouonline/l10n/strings.dart';

class ConversationPane extends StatefulWidget {
  const ConversationPane({
    super.key,
    required this.username,
    required this.highlights,
    this.onClose,
  });

  final String username;
  final MessageHighlights highlights;
  final VoidCallback? onClose;
  AccountSession get session => highlights.session;

  @override
  State<ConversationPane> createState() => _ConversationState();
}

class _ConversationState extends State<ConversationPane> {
  static const _center = ValueKey('message history center');
  final draft = TextEditingController();
  final _history = ScrollController(keepScrollOffset: false);
  late final _controller = ConversationController(
    highlights: widget.highlights,
    username: widget.username,
    embedded: _embedded,
    isVisible: () => messagesVisible(context),
    atLatest: () => _atLatest,
    showLatest: _showLatest,
  );

  bool get _embedded => widget.onClose != null;

  bool get _atLatest {
    if (!_history.hasClients) return true;
    final position = _history.position;
    return (_embedded ? position.extentAfter : position.extentBefore) < 24;
  }

  void _showLatest() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_history.hasClients) return;
      final position = _history.position;
      _history.jumpTo(
        _embedded ? position.maxScrollExtent : position.minScrollExtent,
      );
    });
  }

  @override
  void initState() {
    super.initState();
    unawaited(_controller.load());
  }

  Future<void> _send() =>
      _controller.send(draft.text.trim(), clearDraft: draft.clear);

  @override
  void dispose() {
    _controller.dispose();
    draft.dispose();
    _history.dispose();
    super.dispose();
  }

  Widget _messageBubble(
    DirectMessage message,
    ThemeData theme,
    MaterialLocalizations date,
  ) {
    return Align(
      key: ValueKey(message.id),
      alignment: message.outgoing
          ? AlignmentDirectional.centerEnd
          : AlignmentDirectional.centerStart,
      child: LayoutBuilder(
        builder: (context, constraints) => ConstrainedBox(
          constraints: BoxConstraints(maxWidth: constraints.maxWidth * .9),
          child: Card.filled(
            margin: const EdgeInsets.symmetric(vertical: 4),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
            color: message.outgoing
                ? Color.alphaBlend(
                    theme.colorScheme.primary.withValues(alpha: .15),
                    theme.colorScheme.surface,
                  )
                : theme.colorScheme.surfaceContainerHighest,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SelectableText(message.body),
                  const SizedBox(height: 4),
                  Text(
                    '${date.formatShortDate(message.sentAt)} '
                    '${date.formatTimeOfDay(TimeOfDay.fromDateTime(message.sentAt))}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontSize: 11,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHistory(ThemeData theme, MaterialLocalizations date) {
    final anchor = _controller.anchorId;
    final before = <DirectMessage>[];
    final after = <DirectMessage>[];
    for (final message in _controller.messages) {
      final beforeCenter =
          anchor != null &&
          (_embedded ? message.id < anchor : message.id > anchor);
      (beforeCenter ? before : after).add(message);
    }

    // Each side grows away from the same message, preserving the viewport
    // when a page is inserted on the other side.
    final leading = (_embedded ? before.reversed : before).toList();
    final trailing = (_embedded ? after : after.reversed).toList();
    final historyControl = _controller.nextBefore != null
        ? Center(
            child: TextButton(
              onPressed: _controller.loading
                  ? null
                  : () => _controller.load(older: true),
              child: Text(
                _controller.olderFailed
                    ? context.strings.messageLoadRetry
                    : context.strings.olderDirectMessages,
              ),
            ),
          )
        : null;
    final control = SliverToBoxAdapter(child: historyControl);
    return NotificationListener<ScrollEndNotification>(
      onNotification: (notification) {
        if (notification.depth == 0 && _atLatest && messagesVisible(context)) {
          unawaited(_controller.markLatestRead());
        }
        return false;
      },
      child: CustomScrollView(
        controller: _history,
        primary: false,
        reverse: !_embedded,
        center: _center,
        semanticChildCount: _controller.messages.length,
        slivers: [
          if (_embedded) control,
          SuperSliverList(
            delegate: SliverChildBuilderDelegate(
              (_, index) => _messageBubble(leading[index], theme, date),
              childCount: leading.length,
              semanticIndexCallback: (_, index) => leading.length - 1 - index,
            ),
          ),
          SuperSliverList(
            key: _center,
            delegate: SliverChildBuilderDelegate(
              (_, index) => _messageBubble(trailing[index], theme, date),
              childCount: trailing.length,
              semanticIndexOffset: leading.length,
            ),
          ),
          if (!_embedded) control,
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) =>
      ListenableBuilder(listenable: _controller, builder: _buildPane);

  Widget _buildPane(BuildContext context, Widget? _) {
    final theme = Theme.of(context);
    final date = MaterialLocalizations.of(context);
    final embedded = widget.onClose != null;
    final person = _controller.peer;
    return SafeArea(
      top: !embedded,
      bottom: !embedded,
      child: Column(
        children: [
          if (person != null || embedded)
            ListTile(
              leading: embedded
                  ? null
                  : AccountAvatar(
                      api: widget.session.api,
                      username: widget.username,
                    ),
              title: Text(person?.nickname ?? '@${widget.username}'),
              subtitle: embedded && person != null
                  ? Text('@${person.username}')
                  : null,
              trailing: embedded
                  ? IconButton(
                      tooltip: context.strings.closeConversation,
                      onPressed: widget.onClose,
                      icon: const Icon(Icons.close, size: 18),
                    )
                  : null,
            ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child:
                  _controller.peer == null ||
                      (_controller.messages.isEmpty &&
                          _controller.nextBefore == null)
                  ? Center(
                      child: _controller.loading && _controller.peer == null
                          ? const CircularProgressIndicator()
                          : _controller.missing
                          ? Semantics(
                              liveRegion: true,
                              child: Text(context.strings.messageUserMissing),
                            )
                          : !_controller.failed
                          ? Text(context.strings.noDirectMessages)
                          : null,
                    )
                  : _buildHistory(theme, date),
            ),
          ),
          if (_controller.failed && !_controller.missing)
            TextButton(
              onPressed: _controller.loading ? null : () => _controller.load(),
              child: Text(context.strings.messageLoadRetry),
            ),
          if (_controller.sendFailed)
            Semantics(
              liveRegion: true,
              child: Text(context.strings.messageSendRetry),
            ),
          if (_controller.peer != null && !_controller.missing)
            ColoredBox(
              color: embedded
                  ? theme.colorScheme.surfaceContainerLow
                  : Colors.transparent,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                child: Row(
                  spacing: 8,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: draft,
                        enabled: !_controller.sending,
                        minLines: 1,
                        maxLines: 5,
                        maxLength: 2000,
                        decoration: InputDecoration(
                          border: const OutlineInputBorder(),
                          hintText: context.strings.directMessageInput,
                          counterText: '',
                        ),
                        onChanged: (_) => setState(() {}),
                      ),
                    ),
                    IconButton.filled(
                      tooltip: context.strings.sendPrivateMessage,
                      onPressed:
                          _controller.sending || draft.text.trim().isEmpty
                          ? null
                          : _send,
                      icon: const Icon(Icons.send),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
