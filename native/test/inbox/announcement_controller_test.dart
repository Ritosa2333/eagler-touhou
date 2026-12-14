import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/announcement_controller.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_controller.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';

PublicAnnouncement _announcement(int id) => PublicAnnouncement(
  id: id,
  author: 'Author',
  authorUsername: 'author',
  body: 'announcement $id',
  publishedAt: DateTime.utc(2026, 11, 30),
);

DirectMessage _message(int id, {bool outgoing = false}) => DirectMessage(
  id: id,
  body: 'message $id',
  outgoing: outgoing,
  sentAt: DateTime(2026, 11, 30),
);

class _MessagesApi extends AccountApi {
  final announcementPages = <int?, AnnouncementPage>{};
  final conversationPages = <int?, ConversationPage>{};
  final published = <({String body, String id})>[];
  final sent = <({String body, String id})>[];
  bool canPublish = true;
  int publishFailures = 0;
  int sendFailures = 0;
  Object? conversationFailure;
  Object? announcementFailure;

  @override
  Future<AnnouncementPage> announcements({int? before}) async {
    final error = announcementFailure;
    if (error != null) throw error;
    return announcementPages[before] ??
        (
          items: <PublicAnnouncement>[],
          nextBefore: null,
          canPublish: canPublish,
        );
  }

  @override
  Future<void> publishAnnouncement(String body, String requestId) async {
    if (publishFailures > 0) {
      publishFailures--;
      published.add((body: body, id: requestId));
      throw const AccountRequestException(503, 'UNAVAILABLE');
    }
    published.add((body: body, id: requestId));
    announcementPages[null] = (
      items: [_announcement(100)],
      nextBefore: null,
      canPublish: true,
    );
  }

  @override
  Future<InboxPage> inbox({int? before, bool summary = false}) async =>
      (threads: <MessageThread>[], unread: 0, nextBefore: null);

  @override
  Future<ConversationPage> conversation(String username, {int? before}) async {
    final error = conversationFailure;
    if (error != null) throw error;
    return conversationPages[before]!;
  }

  @override
  Future<void> sendMessage(
    String username,
    String body,
    String requestId,
  ) async {
    sent.add((body: body, id: requestId));
    if (sendFailures > 0) {
      sendFailures--;
      throw const AccountRequestException(503, 'UNAVAILABLE');
    }
    conversationPages[null] = (
      peer: (username: username, nickname: 'Peer'),
      messages: [_message(1), _message(2, outgoing: true)],
      nextBefore: null,
    );
  }

  @override
  Future<void> markRead(String username, int through) async {}

  @override
  Future<AccountIdentity> signIn(String identity, String password) async =>
      (username: 'me', name: 'Me', expiresAt: null);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late _MessagesApi api;
  late AccountSession session;
  late MessageHighlights highlights;

  setUp(() async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    api = _MessagesApi();
    session = AccountSession(api);
    await session.signIn('me', 'secret');
    highlights = MessageHighlights(session, KeyValueStore());
    await pumpEventQueue();
  });

  tearDown(() {
    highlights.dispose();
    session.dispose();
  });

  group('AnnouncementController', () {
    test('loads the first page and appends older pages', () async {
      api.announcementPages[null] = (
        items: [_announcement(3), _announcement(2)],
        nextBefore: 2,
        canPublish: true,
      );
      api.announcementPages[2] = (
        items: [_announcement(1)],
        nextBefore: null,
        canPublish: true,
      );
      var loaded = 0;
      final controller = AnnouncementController(
        highlights,
        onLoaded: () => loaded++,
      );
      addTearDown(controller.dispose);

      await controller.load(refresh: true);
      expect(controller.items.map((e) => e.id), [3, 2]);
      expect(controller.canPublish, isTrue);
      expect(controller.nextBefore, 2);

      await controller.load(more: true);
      expect(controller.items.map((e) => e.id), [3, 2, 1]);
      expect(controller.nextBefore, isNull);
      expect(loaded, 2);
    });

    test(
      'a failed load can be retried; unauthorized expires the session',
      () async {
        final controller = AnnouncementController(highlights);
        addTearDown(controller.dispose);

        api.announcementFailure = const AccountRequestException(503, 'DOWN');
        await controller.load(refresh: true);
        expect(controller.failed, isTrue);
        expect(controller.loading, isFalse);
        expect(session.identity, isNotNull);

        api.announcementFailure = const AccountRequestException(401, 'NO');
        await controller.load(refresh: true);
        expect(controller.failed, isTrue);
        expect(session.identity, isNull);
        await pumpEventQueue();

        api.announcementFailure = null;
        api.announcementPages[null] = (
          items: [_announcement(1)],
          nextBefore: null,
          canPublish: false,
        );
        await controller.load(refresh: true);
        expect(controller.failed, isFalse);
        expect(controller.items.map((e) => e.id), [1]);
      },
    );

    test(
      'publish reuses the request id on retry and reloads on success',
      () async {
        api.announcementPages[null] = (
          items: [],
          nextBefore: null,
          canPublish: true,
        );
        final controller = AnnouncementController(highlights);
        addTearDown(controller.dispose);
        await controller.load(refresh: true);

        api.publishFailures = 1;
        var cleared = 0;
        await controller.publish('hello', clearDraft: () => cleared++);
        expect(controller.publishFailed, isTrue);
        expect(controller.publishing, isFalse);
        expect(cleared, 0);

        await controller.publish('hello', clearDraft: () => cleared++);
        expect(api.published, hasLength(2));
        expect(api.published.first.id, api.published.last.id);
        expect(controller.publishFailed, isFalse);
        expect(controller.published, isTrue);
        expect(controller.pending, isNull);
        expect(cleared, 1);
        expect(controller.items.map((e) => e.id), [100]);
      },
    );

    test('publish ignores empty text and users who cannot publish', () async {
      api.canPublish = false;
      final controller = AnnouncementController(highlights);
      addTearDown(controller.dispose);
      await controller.load(refresh: true);

      await controller.publish('hello', clearDraft: () {});
      expect(api.published, isEmpty);

      api.canPublish = true;
      api.announcementPages[null] = (
        items: [],
        nextBefore: null,
        canPublish: true,
      );
      await controller.load(refresh: true);
      await controller.publish('', clearDraft: () {});
      expect(api.published, isEmpty);
    });
  });

  group('ConversationController', () {
    ConversationController create({
      required List<String> events,
      bool embedded = true,
    }) {
      final controller = ConversationController(
        highlights: highlights,
        username: 'peer',
        embedded: embedded,
        isVisible: () => true,
        atLatest: () => true,
        showLatest: () => events.add('latest'),
      );
      addTearDown(controller.dispose);
      return controller;
    }

    test(
      'first load fills history, anchors it and asks to show the latest',
      () async {
        api.conversationPages[null] = (
          peer: (username: 'peer', nickname: 'Peer'),
          messages: [_message(2), _message(1)],
          nextBefore: 1,
        );
        final events = <String>[];
        final controller = create(events: events);

        await controller.load();

        expect(controller.messages.map((m) => m.id), [1, 2]);
        expect(controller.peer?.nickname, 'Peer');
        expect(controller.nextBefore, 1);
        expect(controller.anchorId, 1, reason: 'embedded anchors the oldest');
        expect(events, ['latest']);
        expect(controller.loading, isFalse);
      },
    );

    test('fullscreen anchors the newest message', () async {
      api.conversationPages[null] = (
        peer: (username: 'peer', nickname: 'Peer'),
        messages: [_message(2), _message(1)],
        nextBefore: null,
      );
      final controller = create(events: [], embedded: false);

      await controller.load();

      expect(controller.anchorId, 2);
    });

    test('an unknown peer is reported as missing', () async {
      api.conversationFailure = const AccountRequestException(404, 'NOT_FOUND');
      final controller = create(events: []);

      await controller.load();

      expect(controller.failed, isTrue);
      expect(controller.missing, isTrue);
      expect(controller.peer, isNull);
    });

    test('older page failure is separate from the latest page', () async {
      api.conversationPages[null] = (
        peer: (username: 'peer', nickname: 'Peer'),
        messages: [_message(5)],
        nextBefore: 5,
      );
      final controller = create(events: []);
      await controller.load();

      api.conversationFailure = const AccountRequestException(
        503,
        'UNAVAILABLE',
      );
      await controller.load(older: true);

      expect(controller.olderFailed, isTrue);
      expect(controller.failed, isFalse);
      expect(controller.messages.map((m) => m.id), [5]);
    });

    test(
      'send reuses the request id after a failure and then shows the latest',
      () async {
        api.conversationPages[null] = (
          peer: (username: 'peer', nickname: 'Peer'),
          messages: [_message(1)],
          nextBefore: null,
        );
        final events = <String>[];
        final controller = create(events: events);
        await controller.load();
        events.clear();

        api.sendFailures = 1;
        var cleared = 0;
        await controller.send('hi', clearDraft: () => cleared++);
        expect(controller.sendFailed, isTrue);
        expect(controller.sending, isFalse);
        expect(cleared, 0);

        await controller.send('hi', clearDraft: () => cleared++);
        expect(api.sent, hasLength(2));
        expect(api.sent.first.id, api.sent.last.id);
        expect(controller.sendFailed, isFalse);
        expect(controller.pending, isNull);
        expect(cleared, 1);
        expect(controller.messages.map((m) => m.id), [1, 2]);
        expect(events, contains('latest'));

        await controller.send('', clearDraft: () => cleared++);
        expect(api.sent, hasLength(2));
      },
    );
  });
}
