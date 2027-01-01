import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/room/presentation/room_chat.dart';

void main() {
  test('room text history, moderation, and delivery use Relay responses', () {
    final outgoing = <Map<String, Object>>[];
    final chat = RoomChat((message) {
      outgoing.add(message);
      return true;
    });
    addTearDown(chat.dispose);
    const room = 'th06mp-4157';
    void relay(Map<String, dynamic> value) => chat.receive(
      value,
      room: room,
      serial: 12,
      participantName: (_, _) => null,
    );
    Map<String, Object> message(int id, String author) => {
      'type': 'free-chat',
      'room': room,
      'serial': 12,
      'clientId': 'fixture-$id',
      'name': '成员',
      'text': '来看第 $id 条',
      'seat': 1,
      'authorId': author,
      'messageId': id,
    };

    expect(chat.sendText('游客', 12), isFalse);
    relay({'type': 'chat-status', 'registered': true, 'authorId': 'myid'});
    expect(chat.sendText('  保留这一条  ', 12), isTrue);
    expect(chat.sendText('并发草稿', 12), isFalse);
    expect(outgoing.single, {
      'type': 'free-chat',
      'text': '保留这一条',
      'chatRequest': isA<String>(),
      'serial': 12,
    });
    relay({'type': 'chat-result', 'action': 'free-chat', 'ok': true});
    expect(chat.busy, isFalse);
    expect(chat.resultRevision, 1);
    expect(chat.result, isNull);

    relay(message(5, 'second'));
    relay({
      'type': 'chat-history',
      'room': room,
      'throughId': 4,
      'entries': [message(3, 'myid'), message(4, 'first')],
    });
    relay(message(5, 'second'));
    expect(chat.messages.map((row) => row.id), [3, 4, 5]);
    expect(chat.report(chat.messages.first, ''), isFalse);
    expect(chat.report(chat.messages.last, ' 测试样例 '), isTrue);
    expect(outgoing.last, {
      'type': 'chat-report',
      'messageId': 5,
      'reason': '测试样例',
      'chatRequest': isA<String>(),
    });
    relay({'type': 'chat-result', 'action': 'chat-report', 'ok': true});
    expect(chat.result, RoomChatResult.reportSent);
    chat.mute('fixture-4');
    relay({'type': 'chat-retract', 'authorId': 'second', 'throughId': 5});
    relay(message(5, 'second'));
    expect(chat.messages.map((row) => row.id), [3]);
    relay({
      'type': 'chat-retract',
      'authorId': 'myid',
      'throughId': 3,
      'bannedUntil': -1,
    });
    expect(chat.messages, isEmpty);
    expect(chat.sendText('禁言时', 12), isFalse);
    chat.connectionLost();
    expect(chat.registered, isFalse);
  });

  testWidgets('late receipts cannot complete another send or report', (
    tester,
  ) async {
    final outgoing = <Map<String, Object>>[];
    final chat = RoomChat((message) {
      outgoing.add(message);
      return true;
    });
    addTearDown(chat.dispose);
    void relay(Map<String, dynamic> value) => chat.receive(
      value,
      room: 'th09mp-4157',
      serial: 8,
      participantName: (_, _) => null,
    );
    relay({'type': 'chat-status', 'registered': true, 'authorId': 'me'});
    expect(chat.sendText('same text', 7), isTrue);
    await tester.pump(const Duration(seconds: 13));
    expect(chat.result, RoomChatResult.timeout);
    expect(chat.sendText('same text', 8), isTrue);
    expect(chat.sendText('blocked', 8), isFalse);
    void receipt(int index, bool ok) => relay({
      'type': 'chat-result',
      'action': outgoing[index]['type'],
      'chatRequest': outgoing[index]['chatRequest'],
      'ok': ok,
      if (!ok) 'code': 'sign-in-required',
    });
    relay({
      'type': 'chat-result',
      'action': 'free-chat',
      'chatRequest': null,
      'ok': true,
    });
    expect(chat.busy, isTrue);
    receipt(0, false);
    receipt(0, false);
    expect(chat.registered, isTrue);
    expect(chat.busy, isTrue);
    receipt(1, true);
    expect(chat.busy, isFalse);
    expect(chat.result, isNull);

    relay({
      'type': 'free-chat',
      'serial': 8,
      'room': 'th09mp-4157',
      'clientId': 'viewer',
      'name': 'Viewer',
      'seat': -1,
      'spectator': true,
      'authorId': 'other',
      'messageId': 4,
      'text': 'hello',
    });
    expect(chat.report(chat.messages.single, ''), isTrue);
    await tester.pump(const Duration(seconds: 23));
    expect(chat.result, RoomChatResult.timeout);
    expect(chat.report(chat.messages.single, ''), isTrue);
    receipt(1, false);
    receipt(2, true);
    expect(chat.busy, isTrue);
    receipt(3, true);
    expect(chat.result, RoomChatResult.reportSent);
  });
}
