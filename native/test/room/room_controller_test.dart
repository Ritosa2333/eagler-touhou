import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/room/domain/room_repository.dart';
import 'package:touhouonline/features/room/presentation/room_controller.dart';
import 'package:touhouonline/features/room/presentation/room_state.dart';
import 'package:touhouonline/shared/domain/game.dart';

const _game = Game(
  id: 'th06',
  number: '06',
  title: '東方紅魔郷',
  subtitle: 'the Embodiment of Scarlet Devil',
  category: BookCategory.windows,
  nameOrder: 0,
  multiplayer: true,
  multiplayerRules: MultiplayerRules(
    product: 'th06mp',
    playerCounts: [2, 3],
    difficulties: ['Easy', 'Normal', 'Hard', 'Lunatic', 'Extra'],
    challengeMode: true,
  ),
);

const _me = 'fixture-local-client';

class _FakeChannel implements RoomChannel {
  final incoming = StreamController<Map<String, dynamic>>();
  final sent = <Map<String, Object>>[];
  @override
  bool isOpen = true;
  @override
  int? closeCode;
  @override
  String? closeReason;
  bool closed = false;

  @override
  Stream<Map<String, dynamic>> get frames => incoming.stream;

  @override
  void send(Map<String, Object> frame) => sent.add(frame);

  @override
  Future<void> close({bool leave = false}) async {
    closed = true;
    isOpen = false;
  }

  /// Server-side close, as the Relay does when it ends the session.
  Future<void> drop({int? code, String? reason}) async {
    closeCode = code;
    closeReason = reason;
    isOpen = false;
    await incoming.close();
  }

  Iterable<Map<String, Object>> of(String type) =>
      sent.where((frame) => frame['type'] == type);
}

class _FakeRepository implements RoomRepository {
  final channels = <_FakeChannel>[];
  final addresses = <Uri>[];
  bool closed = false;

  @override
  Future<RoomChannel> connect(Uri address, {required String origin}) async {
    addresses.add(address);
    final channel = _FakeChannel();
    channels.add(channel);
    return channel;
  }

  @override
  void close() => closed = true;
}

Map<String, Object?> _participant(String id, {String name = 'Player'}) => {
  'clientId': id,
  'name': name,
  'loadout': 0,
};

Map<String, Object?> _room({
  List<String?> seats = const [null, null],
  List<String> spectators = const [],
  String phase = 'lobby',
}) => {
  'playerCount': 2,
  'difficulty': 1,
  'phase': phase,
  'visibility': 'public',
  'seats': [for (final id in seats) id == null ? null : _participant(id)],
  'spectators': [for (final id in spectators) _participant(id)],
};

Future<void> _settle() => Future<void>.delayed(Duration.zero);

({RoomController controller, _FakeRepository repository}) _make({
  RoomRequest request = const RoomRequest(game: _game, code: '4157'),
  RoomInputLoader? readInput,
}) {
  final repository = _FakeRepository();
  final controller = RoomController(
    relay: (
      endpoint: Uri.parse('ws://127.0.0.1:9/relay'),
      origin: Uri.parse('http://127.0.0.1:9'),
      member: 'fixture-member-id',
      products: {'th06mp': _game},
    ),
    request: request,
    repository: repository,
    clientId: _me,
    readInput:
        readInput ??
        (_, {required restrictMovement}) async =>
            (movementMode: 'joystick', touchEnabled: false),
  );
  addTearDown(controller.dispose);
  return (controller: controller, repository: repository);
}

Future<_FakeChannel> _open(
  RoomController controller,
  _FakeRepository repository,
) async {
  controller.start();
  await _settle();
  await _settle();
  return repository.channels.last;
}

void _state(_FakeChannel channel, Map<String, Object?> room, [String? type]) =>
    channel.incoming.add({'type': type ?? 'state', 'room': room});

void main() {
  test('connecting becomes live on the first state frame', () async {
    final (:controller, :repository) = _make();
    expect(controller.phase, isA<RoomConnecting>());
    final channel = await _open(controller, repository);
    expect(controller.phase, isA<RoomConnecting>());
    expect(controller.connection, RoomConnection.connecting);
    expect(repository.addresses.single.queryParameters['intent'], 'join');
    expect(repository.addresses.single.queryParameters['lobby'], _me);

    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();
    final live = controller.phase as RoomLive;
    expect(live.role, isA<RoomUnseated>());
    expect(live.watchReady, isFalse);
    expect(controller.connected, isTrue);
    expect(controller.snapshot, same(live.snapshot));
    expect(controller.ownsRoom, isFalse);
  });

  test('a dropped socket reconnects and keeps the last snapshot', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();

    await channel.drop();
    await _settle();
    final phase = controller.phase as RoomReconnecting;
    expect(phase.problem, RoomProblem.disconnected);
    expect(phase.snapshot?.seats.first?.id, 'fixture-host-id');
    expect(controller.connection, RoomConnection.reconnecting);
    expect(controller.notice, RoomProblem.disconnected);
    expect(controller.connected, isFalse);
  });

  for (final (code, reason, problem) in [
    (4010, 'removed', RoomProblem.removed),
    (4004, 'expired', RoomProblem.expired),
    (4009, 'conflict', RoomProblem.conflictingMembership),
    (4008, 'connection limit', RoomProblem.connectionLimit),
  ]) {
    test('close code $code ends the session as $problem', () async {
      final (:controller, :repository) = _make();
      final channel = await _open(controller, repository);
      _state(channel, _room(seats: ['fixture-host-id', null]));
      await _settle();

      await channel.drop(code: code, reason: reason);
      await _settle();
      final closed = controller.phase as RoomClosed;
      expect(closed.problem, problem);
      expect(closed.lastSnapshot, isNotNull);
      expect(controller.connection, RoomConnection.closed);
      expect(controller.notice, problem);
      expect(repository.channels, hasLength(1));
    });
  }

  test('watch request sends spectate and spectator-start readies it', () async {
    final (:controller, :repository) = _make(
      request: const RoomRequest(game: _game, code: '4157', watch: true),
    );
    final channel = await _open(controller, repository);
    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();
    expect(channel.of('spectate'), hasLength(1));
    expect(controller.watchReady, isFalse);

    _state(
      channel,
      _room(
        seats: ['fixture-host-id', 'fixture-peer-id'],
        spectators: [_me],
        phase: 'running',
      ),
      'spectator-start',
    );
    await _settle();
    final live = controller.phase as RoomLive;
    expect(live.role, isA<RoomSpectating>());
    expect(live.watchReady, isTrue);
    expect(controller.watching, isTrue);

    _state(
      channel,
      _room(spectators: [_me], phase: 'lobby'),
      'spectator-waiting',
    );
    await _settle();
    expect((controller.phase as RoomLive).watchReady, isFalse);
  });

  test('a created room takes seat 0 on first admission', () async {
    final (:controller, :repository) = _make(
      request: const RoomRequest(
        game: _game,
        code: '4157',
        create: (
          players: 2,
          difficulty: 1,
          private: true,
          limitMovement: false,
          unrated: false,
        ),
      ),
    );
    final channel = await _open(controller, repository);
    final query = repository.addresses.single.queryParameters;
    expect(query['intent'], 'create');
    expect(query['visibility'], 'private');

    _state(channel, _room());
    await _settle();
    await _settle();
    final take = channel.of('take-seat').single;
    expect(take['seat'], 0);
    expect(take['movementMode'], 'joystick');

    _state(channel, _room(seats: [_me, null]));
    await _settle();
    expect((controller.phase as RoomLive).role, isA<RoomSeated>());
    expect(controller.localSeat, 0);
    expect(controller.ownsRoom, isTrue);
  });

  test('only the seat 0 owner can change options', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    _state(channel, _room(seats: ['fixture-host-id', _me]));
    await _settle();
    const options = (
      players: 3,
      difficulty: 2,
      private: true,
      limitMovement: false,
      unrated: false,
    );
    expect(controller.localSeat, 1);
    expect(controller.ownsRoom, isFalse);
    controller.changeOptions(options);
    controller.manageSeat(1, _me, remove: true);
    expect(channel.of('settings'), isEmpty);
    expect(channel.of('remove-player'), isEmpty);

    _state(channel, _room(seats: [_me, null]));
    await _settle();
    expect(controller.ownsRoom, isTrue);
    controller.changeOptions(options);
    expect(channel.of('settings').single['playerCount'], 3);
  });

  test('reconnect does not run auto seat again', () async {
    final (:controller, :repository) = _make(
      request: const RoomRequest(game: _game, code: '4157', autoSeat: true),
    );
    final channel = await _open(controller, repository);
    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();
    await _settle();
    expect(channel.of('take-seat').single['seat'], 1);

    await channel.drop();
    await _settle();
    expect(controller.phase, isA<RoomReconnecting>());
    controller.reconnect();
    await _settle();
    await _settle();
    final second = repository.channels.last;
    expect(second, isNot(same(channel)));

    // The Relay forgot the seat; a fresh state must not trigger autoSeat.
    _state(second, _room(seats: ['fixture-host-id', null]));
    await _settle();
    await _settle();
    expect(controller.connected, isTrue);
    expect(second.of('take-seat'), isEmpty);
    expect(second.of('spectate'), isEmpty);
  });

  test('stale frames from a retired socket are ignored', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    _state(first, _room(seats: ['fixture-host-id', null]));
    await _settle();
    controller.refreshIdentity();
    await _settle();
    await _settle();
    expect(repository.channels, hasLength(2));
    expect(first.closed, isTrue);
    expect(controller.phase, isA<RoomReconnecting>());
    _state(first, _room(seats: ['fixture-host-id', _me]));
    await _settle();
    expect(controller.connected, isFalse);
    expect(controller.localSeat, isNull);
  });

  test('relay rejection shows up as a notice with its detail', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    channel.incoming.add({'type': 'error', 'error': '房间已满'});
    await _settle();
    expect((controller.phase as RoomConnecting).notice, RoomProblem.rejected);
    expect(controller.phase.serverDetail, '房间已满');
  });

  test('leave closes the channel and releases the repository', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();
    await controller.leave();
    expect(channel.closed, isTrue);
    expect(repository.closed, isTrue);
    expect(controller.connected, isTrue, reason: 'leave keeps the last phase');
  });
}
