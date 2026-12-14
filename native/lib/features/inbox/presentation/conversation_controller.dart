import 'dart:async';

import 'package:collection/collection.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';

/// Owns history paging, read receipts and sending of one conversation.
///
/// The view supplies scroll and visibility facts through callbacks; the
/// controller never touches widgets or navigation.
class ConversationController extends ChangeNotifier {
  ConversationController({
    required this.highlights,
    required this.username,
    required this.embedded,
    required this.isVisible,
    required this.atLatest,
    required this.showLatest,
  }) {
    highlights.inboxRefreshRevision.addListener(_refreshIfVisible);
  }

  final MessageHighlights highlights;
  final String username;

  /// Embedded panes grow downwards; fullscreen pages grow upwards.
  final bool embedded;
  final bool Function() isVisible;

  /// Whether the viewport currently sits at the newest message.
  final bool Function() atLatest;

  /// Asks the view to scroll to the newest message once laid out.
  final VoidCallback showLatest;

  AccountSession get session => highlights.session;

  List<DirectMessage> messages = [];
  MessagePeer? peer;
  int? nextBefore;
  int? anchorId;
  bool loading = false;
  bool olderFailed = false;
  bool failed = false;
  bool sending = false;
  bool missing = false;
  bool sendFailed = false;
  ({String id, String body})? pending;

  Future<void>? _loadRequest;
  bool _disposed = false;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _refreshIfVisible() {
    if (!_disposed && !sending && isVisible()) unawaited(load());
  }

  Future<void> load({bool older = false, bool scrollToLatest = false}) {
    final existing = _loadRequest;
    if (existing != null) return existing;
    if (older && nextBefore == null) return Future.value();
    return _loadRequest = _load(
      older: older,
      scrollToLatest: scrollToLatest,
    ).whenComplete(() => _loadRequest = null);
  }

  Future<void> _load({
    required bool older,
    required bool scrollToLatest,
  }) async {
    final viewer = session.identity?.username;
    loading = true;
    if (older) {
      olderFailed = false;
    } else {
      failed = false;
    }
    _notify();
    try {
      final page = await session.api.conversation(
        username,
        before: older ? nextBefore : null,
      );
      if (_disposed || session.identity?.username != viewer) return;
      final previousLatest = messages.lastOrNull?.id;
      final byId = {
        for (final message in messages) message.id: message,
        for (final message in page.messages) message.id: message,
      };
      var newerPage = page;
      while (!older &&
          previousLatest != null &&
          newerPage.messages.isNotEmpty &&
          newerPage.messages.first.id > previousLatest &&
          newerPage.nextBefore != null) {
        newerPage = await session.api.conversation(
          username,
          before: newerPage.nextBefore,
        );
        if (_disposed || session.identity?.username != viewer) return;
        for (final message in newerPage.messages) {
          byId[message.id] = message;
        }
      }
      final firstLoad = messages.isEmpty;
      final sorted = byId.values.toList()..sort((a, b) => a.id.compareTo(b.id));
      final wasAtLatest = atLatest();
      missing = false;
      peer = page.peer;
      if (older || messages.isEmpty) nextBefore = page.nextBefore;
      messages = sorted;
      anchorId ??= (embedded ? sorted.firstOrNull : sorted.lastOrNull)?.id;
      _notify();
      final latestChanged = previousLatest != sorted.lastOrNull?.id;
      if (!older &&
          (scrollToLatest || firstLoad || (wasAtLatest && latestChanged))) {
        showLatest();
      }
      if (!older && (wasAtLatest || scrollToLatest) && isVisible()) {
        await markLatestRead();
      }
    } catch (error) {
      if (_disposed || session.identity?.username != viewer) return;
      session.expireIfUnauthorized(error);
      if (older) {
        olderFailed = true;
      } else {
        failed = true;
      }
      missing =
          peer == null &&
          error is AccountRequestException &&
          error.status == 404;
      _notify();
    } finally {
      if (!_disposed) {
        loading = false;
        _notify();
      }
    }
  }

  Future<void> markLatestRead() async {
    final latest = messages.lastWhereOrNull((message) => !message.outgoing);
    if (latest == null) return;
    try {
      await highlights.markConversationRead(username, latest.id);
    } catch (error) {
      if (!_disposed) session.expireIfUnauthorized(error);
    }
  }

  /// Sends [body]; a retry of the same text reuses its request id.
  Future<void> send(String body, {required VoidCallback clearDraft}) async {
    if (sending || body.isEmpty) return;
    final id = pending?.body == body ? pending!.id : const Uuid().v4();
    pending = (id: id, body: body);
    sending = true;
    sendFailed = false;
    _notify();
    try {
      await session.api.sendMessage(username, body, id);
      if (_disposed) return;
      pending = null;
      clearDraft();
      await _loadRequest;
      if (!_disposed) await load(scrollToLatest: true);
    } catch (error) {
      if (_disposed) return;
      session.expireIfUnauthorized(error);
      sendFailed = true;
      _notify();
    } finally {
      if (!_disposed) {
        sending = false;
        _notify();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    highlights.inboxRefreshRevision.removeListener(_refreshIfVisible);
    super.dispose();
  }
}
