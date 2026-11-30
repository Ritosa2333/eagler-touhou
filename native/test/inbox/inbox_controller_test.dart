import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/inbox_controller.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';

class _InboxApi extends AccountApi {
  final pages = <int?, InboxPage>{};
  final requests = <({int? before, bool summary})>[];
  Object? failure;

  @override
  Future<InboxPage> inbox({int? before, bool summary = false}) async {
    requests.add((before: before, summary: summary));
    final error = failure;
    if (error != null) throw error;
    return pages[before] ??
        (threads: <MessageThread>[], unread: 0, nextBefore: null);
  }

  @override
  Future<AnnouncementPage> announcements({int? before}) async =>
      (items: <PublicAnnouncement>[], nextBefore: null, canPublish: false);

  @override
  Future<AccountIdentity> signIn(String identity, String password) async =>
      (username: 'me', name: 'Me', expiresAt: null);
}

MessageThread _thread(String username, int lastId, {int unread = 0}) => (
  peer: (username: username, nickname: username.toUpperCase()),
  lastMessage: DirectMessage(
    id: lastId,
    body: 'message $lastId',
    outgoing: false,
    sentAt: DateTime(2026, 11, 30),
  ),
  unread: unread,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late _InboxApi api;
  late AccountSession session;
  late MessageHighlights highlights;
  late InboxController controller;
  var visible = true;

  setUp(() async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    visible = true;
    api = _InboxApi();
    session = AccountSession(api);
    await session.signIn('me', 'secret');
    highlights = MessageHighlights(session, KeyValueStore());
    await pumpEventQueue();
    api.requests.clear();
    controller = InboxController(highlights, isVisible: () => visible);
  });

  tearDown(() {
    controller.dispose();
    highlights.dispose();
    session.dispose();
  });

  test('loads threads newest first and exposes the next page cursor', () async {
    api.pages[null] = (
      threads: [_thread('older', 3), _thread('newer', 9, unread: 2)],
      unread: 2,
      nextBefore: 3,
    );

    final states = <bool>[];
    controller.addListener(() => states.add(controller.loading));
    await controller.load();

    expect(controller.threads.map((t) => t.peer.username), ['newer', 'older']);
    expect(controller.nextBefore, 3);
    expect(controller.failed, isFalse);
    expect(controller.loading, isFalse);
    expect(states.first, isTrue, reason: 'loading is announced before data');
    expect(states.last, isFalse);
  });

  test('older page merges by peer and keeps the thread order', () async {
    api.pages[null] = (
      threads: [_thread('a', 9), _thread('b', 5)],
      unread: 0,
      nextBefore: 5,
    );
    api.pages[5] = (
      threads: [_thread('b', 4), _thread('c', 2)],
      unread: 0,
      nextBefore: null,
    );

    await controller.load();
    await controller.load(more: true);

    expect(controller.threads.map((t) => t.peer.username), ['a', 'b', 'c']);
    expect(controller.nextBefore, isNull);
    expect(api.requests.map((r) => r.before), [null, 5]);

    await controller.load(more: true);
    expect(api.requests, hasLength(2), reason: 'no cursor, no request');
  });

  test(
    'failure keeps older-page retry and expires an unauthorized session',
    () async {
      api.pages[null] = (threads: [_thread('a', 9)], unread: 0, nextBefore: 9);
      await controller.load();

      api.failure = const AccountRequestException(503, 'UNAVAILABLE');
      await controller.load(more: true);
      expect(controller.failed, isTrue);
      expect(controller.retryOlderThreads, isTrue);
      expect(session.identity, isNotNull);

      api.failure = const AccountRequestException(401, 'SIGN_IN_REQUIRED');
      await controller.load();
      expect(controller.failed, isTrue);
      expect(controller.retryOlderThreads, isFalse);
      expect(session.identity, isNull);
    },
  );

  test('normalizes typed usernames and flags invalid ones', () {
    expect(controller.validateUsername('  @Alice '), 'alice');
    expect(controller.invalidUsername, isFalse);

    expect(controller.validateUsername('..'), isNull);
    expect(controller.invalidUsername, isTrue);

    expect(controller.validateUsername('bob'), 'bob');
    expect(controller.invalidUsername, isFalse);
  });

  test('refresh signals reload only while the inbox is visible', () async {
    api.pages[null] = (threads: [_thread('a', 1)], unread: 0, nextBefore: null);
    await controller.load();
    api.requests.clear();

    visible = false;
    highlights.inboxRefreshRevision.value++;
    await pumpEventQueue();
    expect(api.requests, isEmpty);

    visible = true;
    highlights.conversationReadRevision.value++;
    await pumpEventQueue();
    expect(api.requests.where((r) => !r.summary), hasLength(1));
  });

  test('a refresh during loading is replayed once after it finishes', () async {
    api.pages[null] = (threads: [_thread('a', 1)], unread: 0, nextBefore: null);
    final first = controller.load();
    highlights.inboxRefreshRevision.value++;
    highlights.inboxRefreshRevision.value++;
    await first;
    await pumpEventQueue();

    expect(api.requests.where((r) => !r.summary), hasLength(2));
  });

  test('a response arriving after dispose is ignored', () async {
    api.pages[null] = (threads: [_thread('a', 1)], unread: 0, nextBefore: null);
    final late = InboxController(highlights, isVisible: () => true);
    final pending = late.load();
    late.dispose();
    await pending;

    expect(late.threads, isEmpty);
  });
}
