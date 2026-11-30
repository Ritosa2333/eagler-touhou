import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';

/// Owns announcement paging and publishing requests of the announcement tab.
class AnnouncementController extends ChangeNotifier {
  AnnouncementController(this.highlights, {this.onLoaded});

  final MessageHighlights highlights;

  /// Called after a page of announcements replaced or extended [items].
  final VoidCallback? onLoaded;

  AccountSession get session => highlights.session;

  List<PublicAnnouncement> items = [];
  bool canPublish = false;
  bool publishing = false;
  bool publishFailed = false;
  bool published = false;
  bool loading = false;
  bool failed = false;
  int? nextBefore;
  ({String id, String body})? pending;

  bool _disposed = false;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  Future<void> load({
    bool more = false,
    bool refresh = false,
    bool afterPublish = false,
  }) async {
    if (loading) return;
    loading = true;
    failed = false;
    _notify();
    try {
      final page = afterPublish
          ? await highlights.publishedAnnouncement()
          : await highlights.announcements(
              before: more ? nextBefore : null,
              refresh: refresh,
            );
      if (_disposed) return;
      items = more ? [...items, ...page.items] : page.items;
      nextBefore = page.nextBefore;
      canPublish = page.canPublish;
      loading = false;
      _notify();
      onLoaded?.call();
    } catch (error) {
      if (_disposed) return;
      session.expireIfUnauthorized(error);
      loading = false;
      failed = true;
      _notify();
    }
  }

  /// Publishes [body]; a retry of the same text reuses its request id.
  Future<void> publish(String body, {required VoidCallback clearDraft}) async {
    if (!canPublish || publishing || loading || body.isEmpty) return;
    final id = pending?.body == body ? pending!.id : const Uuid().v4();
    pending = (id: id, body: body);
    publishing = true;
    published = false;
    publishFailed = false;
    _notify();
    try {
      await session.api.publishAnnouncement(body, id);
      if (_disposed) return;
      pending = null;
      clearDraft();
      await load(afterPublish: true);
      if (!_disposed) {
        published = true;
        _notify();
      }
    } catch (error) {
      if (_disposed) return;
      session.expireIfUnauthorized(error);
      publishFailed = true;
      _notify();
    } finally {
      if (!_disposed) {
        publishing = false;
        _notify();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
