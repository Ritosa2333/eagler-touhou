import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_controller.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_entry.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/l10n/strings.dart';

class AnnouncementList extends StatefulWidget {
  const AnnouncementList({
    super.key,
    required this.highlights,
    required this.padding,
  });

  final EdgeInsets padding;

  final MessageHighlights highlights;
  AccountSession get session => highlights.session;

  @override
  State<AnnouncementList> createState() => _AnnouncementListState();
}

class _AnnouncementListState extends State<AnnouncementList>
    with AutomaticKeepAliveClientMixin {
  final draft = TextEditingController();
  late final _controller = AnnouncementController(
    widget.highlights,
    onLoaded: _markVisible,
  );
  TabController? _tabs;

  void _markVisible() {
    final tabs = _tabs;
    if (tabs != null && tabs.index == 0 && !tabs.indexIsChanging) {
      widget.highlights.markAnnouncementsSeen(_controller.items);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final tabs = DefaultTabController.of(context);
    if (_tabs == tabs) return;
    _tabs?.removeListener(_markVisible);
    _tabs = tabs;
    tabs.addListener(_markVisible);
    _markVisible();
  }

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    unawaited(_controller.load());
  }

  Future<void> _publish() =>
      _controller.publish(draft.text.trim(), clearDraft: draft.clear);

  @override
  void dispose() {
    _tabs?.removeListener(_markVisible);
    _controller.dispose();
    draft.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return ListenableBuilder(
      listenable: _controller,
      builder: (context, _) {
        return RefreshIndicator(
          onRefresh: () => _controller.load(refresh: true),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: widget.padding,
            children: [
              if (_controller.canPublish)
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 740),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      spacing: 8,
                      children: [
                        TextField(
                          controller: draft,
                          enabled: !_controller.publishing,
                          minLines: 3,
                          maxLines: 8,
                          maxLength: 4000,
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            border: OutlineInputBorder(),
                            hintText: context.strings.announcementInput,
                          ),
                        ),
                        if (_controller.publishFailed)
                          Semantics(
                            liveRegion: true,
                            child: Text(
                              context.strings.announcementPublishRetry,
                            ),
                          ),
                        FilledButton.icon(
                          onPressed:
                              _controller.publishing ||
                                  _controller.loading ||
                                  draft.text.trim().isEmpty
                              ? null
                              : _publish,
                          icon: const Icon(Icons.send),
                          label: Text(context.strings.publishAnnouncement),
                        ),
                      ],
                    ),
                  ),
                ),
              if (_controller.published)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(context.strings.announcementPublishedNotice),
                  ),
                ),
              if (_controller.items.isEmpty &&
                  !_controller.loading &&
                  !_controller.failed)
                Center(child: Text(context.strings.noAnnouncements)),
              for (final (index, entry) in _controller.items.indexed)
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 740),
                    child: AnnouncementEntry(
                      key: ValueKey(entry.id),
                      api: widget.session.api,
                      entry: entry,
                      connectAbove: index > 0,
                      connectBelow: index + 1 < _controller.items.length,
                    ),
                  ),
                ),
              if (_controller.loading)
                const Center(child: CircularProgressIndicator()),
              if (!_controller.loading &&
                  (_controller.failed || _controller.nextBefore != null))
                Center(
                  child: TextButton(
                    onPressed: () => _controller.load(
                      more: _controller.nextBefore != null,
                      refresh: _controller.failed,
                    ),
                    child: Text(
                      _controller.failed
                          ? context.strings.messageLoadRetry
                          : context.strings.loadMoreMessages,
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
