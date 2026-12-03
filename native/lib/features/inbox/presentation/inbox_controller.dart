import 'dart:async';

import 'package:flutter/foundation.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';

/// Owns the thread list requests of the private-message inbox.
///
/// [isVisible] tells whether the inbox is the foreground tab, so background
/// refresh notifications do not trigger requests for hidden lists.
class InboxController extends ChangeNotifier {
  InboxController(this.highlights, {required this.isVisible}) {
    highlights.inboxRefreshRevision.addListener(_refreshIfVisible);
    highlights.conversationReadRevision.addListener(_refreshIfVisible);
  }

  final MessageHighlights highlights;
  final bool Function() isVisible;

  AccountSession get session => highlights.session;

  List<MessageThread> threads = [];
  bool loading = false;
  bool failed = false;
  int? nextBefore;
  bool invalidUsername = false;

  /// Whether the retry button continues from the older-threads cursor.
  bool retryOlderThreads = false;

  bool _refreshAfterLoad = false;
  bool _loadedOlderThreads = false;
  bool _disposed = false;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _refreshIfVisible() {
    if (_disposed || !isVisible()) return;
    if (loading) {
      _refreshAfterLoad = true;
    } else {
      unawaited(load());
    }
  }

  Future<void> load({bool more = false}) async {
    if (session.identity == null) return;
    if (loading || (more && nextBefore == null)) return;
    loading = true;
    failed = false;
    retryOlderThreads = more;
    _notify();
    try {
      final page = await session.api.inbox(before: more ? nextBefore : null);
      if (_disposed) return;
      final byUsername = <String, MessageThread>{
        if (more || _loadedOlderThreads)
          for (final thread in threads) thread.peer.username: thread,
        for (final thread in page.threads) thread.peer.username: thread,
      };
      threads = byUsername.values.toList()
        ..sort((a, b) => b.lastMessage.id.compareTo(a.lastMessage.id));
      if (more || !_loadedOlderThreads) nextBefore = page.nextBefore;
      _loadedOlderThreads |= more;
      _notify();
    } catch (error) {
      if (_disposed) return;
      session.expireIfUnauthorized(error);
      failed = true;
      _notify();
    } finally {
      if (!_disposed) {
        loading = false;
        _notify();
        if (_refreshAfterLoad) {
          _refreshAfterLoad = false;
          unawaited(load());
        }
      }
    }
  }

  /// Returns the normalized message username, or null after flagging bad input.
  String? validateUsername(String raw) {
    final username = raw.trim().replaceFirst(RegExp(r'^@'), '').toLowerCase();
    final valid = AccountApi.isMessageUsername(username);
    invalidUsername = !valid;
    _notify();
    return valid ? username : null;
  }

  @override
  void dispose() {
    _disposed = true;
    highlights.inboxRefreshRevision.removeListener(_refreshIfVisible);
    highlights.conversationReadRevision.removeListener(_refreshIfVisible);
    super.dispose();
  }
}
