import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/lobby/domain/lobby_models.dart';
import 'package:touhouonline/features/lobby/domain/lobby_repository.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_controller.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_state.dart';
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

const _token = 'fixture-recovery-token';

class _FakeChannel implements LobbyChannel {
  final incoming = StreamController<Map<String, dynamic>>();
  final refreshes = <String>[];
  final releases = <String>[];
  bool closed = false;

  @override
  Stream<Map<String, dynamic>> get frames => incoming.stream;

  @override
  void requestRefresh(String product) => refreshes.add(product);

  @override
  void requestRelease(String recoveryToken) => releases.add(recoveryToken);

  @override
  Future<void> close() async => closed = true;
}

class _FakeRepository implements LobbyRepository {
  _FakeRepository({this.manifest, this.manifestError});

  LobbyManifest? manifest;
  Object? manifestError;
  Object? connectError;
  final channels = <_FakeChannel>[];
  bool closed = false;

  @override
  Future<LobbyManifest> readManifest() async {
    if (manifestError != null) throw manifestError!;
    return manifest ??
        const LobbyManifest(
          gameIds: {'th06'},
          relays: ['wss://relay.example/room'],
        );
  }

  @override
  Future<String> member() async => 'fixture-member-id';

  @override
  Future<LobbyChannel> connect(Uri relay, {required String member}) async {
    if (connectError != null) throw connectError!;
    final channel = _FakeChannel();
    channels.add(channel);
    return channel;
  }

  @override
  void close() => closed = true;
}

Map<String, Object?> _directory({
  List<Map<String, Object?>> rooms = const [],
  Map<String, Object?>? mine,
  bool recovery = true,
}) => {
  'type': 'directory',
  'version': 1,
  'rooms': rooms,
  'total': rooms.length,
  'membershipRecovery': recovery,
  'mine': ?mine,
};

Map<String, Object?> _room(String code) => {
  'product': 'th06mp',
  'code': code,
  'capacity': 2,
  'phase': 'lobby',
  'joinable': true,
  'seats': [
    {'initial': 'A'},
    null,
  ],
};

Map<String, Object?> _membership(String token) => {
  'product': 'th06mp',
  'code': '4162',
  'recoveryToken': token,
};

Future<void> _settle() async {
  for (var i = 0; i < 4; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

LobbyController _make(_FakeRepository repository) {
  final controller = LobbyController(
    const [_game],
    origin: Uri.https('example.test'),
    repository: repository,
  );
  addTearDown(controller.dispose);
  return controller;
}

Future<_FakeChannel> _live(
  LobbyController controller,
  _FakeRepository repository, [
  Map<String, Object?>? frame,
]) async {
  controller.start();
  await _settle();
  final channel = repository.channels.last;
  channel.incoming.add(frame ?? _directory());
  await _settle();
  return channel;
}

void main() {
  test('loading becomes live on the first directory frame', () async {
    final repository = _FakeRepository();
    final controller = _make(repository);
    expect(controller.state, isA<LobbyLoading>());

    controller.start();
    await _settle();
    expect(controller.state, isA<LobbyLoading>(), reason: 'no frame yet');
    expect(repository.channels, hasLength(1));

    repository.channels.single.incoming.add(_directory(rooms: [_room('4157')]));
    await _settle();
    final live = controller.state as LobbyLive;
    expect(live.refreshing, isFalse);
    expect(live.rooms.single.code, '4157');
    expect(live.total, 1);
    expect(controller.connection, LobbyConnection.live);
    expect(controller.roomRelay?.member, 'fixture-member-id');
    expect(controller.availableGameIds.value, {'th06'});
  });

  test('a manifest without relays is unconfigured', () async {
    final repository = _FakeRepository(
      manifest: const LobbyManifest(gameIds: {'th06'}, relays: []),
    );
    final controller = _make(repository);
    controller.start();
    await _settle();
    expect(controller.state, isA<LobbyUnconfigured>());
    expect(controller.connection, LobbyConnection.unconfigured);
    expect(controller.rooms, isEmpty);
    expect(controller.roomRelay, isNull);
    expect(repository.channels, isEmpty);
  });

  test('a manifest without published titles is unconfigured', () async {
    final repository = _FakeRepository(
      manifest: const LobbyManifest(
        gameIds: {},
        relays: ['wss://relay.example/room'],
      ),
    );
    final controller = _make(repository);
    controller.start();
    await _settle();
    expect(controller.state, isA<LobbyUnconfigured>());
    expect(controller.availableGameIds.value, isEmpty);
  });

  test('a failing manifest goes offline and keeps the failure', () async {
    final repository = _FakeRepository(manifestError: StateError('down'));
    final controller = _make(repository);
    controller.start();
    await _settle();
    final offline = controller.state as LobbyOffline;
    expect(offline.failure, LobbyFailure.loadFailed);
    expect(controller.failure, LobbyFailure.loadFailed);
  });

  test('connect failures map to offline failures', () async {
    final unreachable = _FakeRepository()..connectError = StateError('refused');
    final first = _make(unreachable)..start();
    await _settle();
    expect(first.failure, LobbyFailure.unavailable);

    final slow = _FakeRepository()..connectError = TimeoutException('slow');
    final second = _make(slow)..start();
    await _settle();
    expect(second.failure, LobbyFailure.timeout);
  });

  test('a dropped socket goes offline and keeps the last rooms', () async {
    final repository = _FakeRepository();
    final controller = _make(repository);
    final channel = await _live(
      controller,
      repository,
      _directory(rooms: [_room('4157')]),
    );
    await channel.incoming.close();
    await _settle();
    final offline = controller.state as LobbyOffline;
    expect(offline.failure, LobbyFailure.disconnected);
    expect(offline.rooms.single.code, '4157');
    expect(controller.roomRelay, isNull);
  });

  test('refresh is paced and marks the live state as refreshing', () async {
    final repository = _FakeRepository();
    final controller = _make(repository);
    final channel = await _live(controller, repository);
    controller.refresh();
    expect((controller.state as LobbyLive).refreshing, isTrue);
    expect(channel.refreshes, isEmpty);
    await Future<void>.delayed(const Duration(milliseconds: 250));
    expect(channel.refreshes, ['']);
    channel.incoming.add(_directory(rooms: [_room('4158')]));
    await _settle();
    expect((controller.state as LobbyLive).refreshing, isFalse);
    expect(controller.rooms.single.code, '4158');
  });

  group('release membership', () {
    for (final (scenario, releases) in [
      ('previous title listed', true),
      ('previous title delayed', true),
      ('reservation before readmission', true),
      ('repeated directory updates', true),
      ('previous seat replaced', false),
      ('previous seat expired', false),
      ('different room', false),
      ('unknown old owner', false),
      ('directory interrupted', false),
      ('reenter same room', false),
      ('deadline not extended', false),
    ]) {
      testWidgets('departure during title switch ($scenario)', (tester) async {
        const seat = (product: 'th06mp', code: '4162', token: _token);
        const previous = (product: 'th10mp', code: '4162', token: 'old-seat');
        final old = {..._membership('old-seat'), 'product': 'th10mp'};
        final replaced = {...old, 'recoveryToken': 'replacement'};
        final reserved = _directory(mine: _membership('temporary'));
        final repository = _FakeRepository();
        final controller = _make(repository)..start();
        await tester.pump();
        final channel = repository.channels.single;
        channel.incoming.add(
          _directory(
            mine: switch (scenario) {
              'previous title listed' => old,
              'previous seat replaced' => replaced,
              _ => null,
            },
          ),
        );
        await tester.pump();
        controller.releaseDisconnectedSeat(
          controller.roomRelay!,
          seat,
          previous: previous,
        );
        switch (scenario) {
          case 'previous title delayed':
            channel.incoming.add(_directory(mine: old));
          case 'reservation before readmission':
            channel.incoming.add(reserved);
          case 'repeated directory updates':
            channel.incoming
              ..add(_directory(mine: old))
              ..add(_directory(mine: old))
              ..add(reserved)
              ..add(reserved);
          case 'unknown old owner':
            channel.incoming.add(_directory(mine: replaced));
          case 'previous seat expired':
            channel.incoming.add(_directory());
          case 'different room':
            channel.incoming.add(_directory(mine: {...old, 'code': '5274'}));
          case 'directory interrupted':
            channel.incoming.add(reserved);
            unawaited(channel.incoming.close());
            await tester.pump();
            await tester.pump(const Duration(seconds: 3));
          case 'reenter same room':
            channel.incoming.add(reserved);
            await tester.pump();
            controller.cancelPendingDeparture();
            channel.incoming.add(_directory(mine: _membership('new-owner')));
          case 'deadline not extended':
            await tester.pump(const Duration(seconds: 5));
            channel.incoming.add(reserved);
            await tester.pump();
            await tester.pump(const Duration(seconds: 3));
        }
        await tester.pump();
        expect(channel.releases, isEmpty);
        final latest = repository.channels.last;
        latest.incoming.add(_directory(mine: _membership(_token)));
        await tester.pump();
        expect(latest.releases, [if (releases) _token]);
        latest.incoming.add(_directory());
        await tester.pump();
        expect(controller.releasingMembership, isFalse);
      });
    }

    for (final change in [
      'another member',
      'another Relay',
      'another session',
      'another room',
      'unsupported',
      'reenter',
      'expired',
      'offline',
    ]) {
      testWidgets('a late directory cannot evict a new seat ($change)', (
        tester,
      ) async {
        final repository = _FakeRepository();
        final controller = _make(repository)..start();
        await tester.pump();
        final channel = repository.channels.single;
        channel.incoming.add(_directory());
        await tester.pump();
        final relay = controller.roomRelay!;
        controller.releaseDisconnectedSeat(
          (
            endpoint: change == 'another Relay'
                ? Uri.parse('wss://other.example/room')
                : relay.endpoint,
            origin: relay.origin,
            member: change == 'another member'
                ? 'replacement-member'
                : relay.member,
            products: relay.products,
          ),
          (product: 'th06mp', code: '4162', token: _token),
        );
        switch (change) {
          case 'another session':
            channel.incoming.add(_directory(mine: _membership('new-binding')));
          case 'another room':
            channel.incoming.add(
              _directory(mine: {..._membership(_token), 'code': '9012'}),
            );
          case 'unsupported':
            channel.incoming.add(_directory(recovery: false));
          case 'reenter':
            controller.cancelPendingDeparture();
          case 'expired':
            await tester.pump(const Duration(seconds: 9));
          case 'offline':
            unawaited(channel.incoming.close());
            await tester.pump();
            await tester.pump(const Duration(seconds: 3));
        }
        await tester.pump();
        final latest = repository.channels.last;
        latest.incoming.add(_directory(mine: _membership(_token)));
        await tester.pump();
        expect(channel.releases, isEmpty);
        expect(latest.releases, isEmpty);
        expect(controller.canReleaseMembership, isTrue);
      });
    }

    test('released when the Relay drops the membership', () async {
      final repository = _FakeRepository();
      final controller = _make(repository);
      final channel = await _live(
        controller,
        repository,
        _directory(mine: _membership(_token)),
      );
      expect(controller.occupiedRoomCode, '4162');
      expect(controller.canReleaseMembership, isTrue);

      final result = controller.releaseMembership();
      expect(controller.releasingMembership, isTrue);
      expect(channel.releases, [_token]);
      channel.incoming.add(_directory());
      expect(await result, LobbyReleaseResult.released);
      expect(controller.occupiedRoomCode, isNull);
      expect(controller.releasingMembership, isFalse);
    });

    test('changed when the Relay reports another token', () async {
      final repository = _FakeRepository();
      final controller = _make(repository);
      final channel = await _live(
        controller,
        repository,
        _directory(mine: _membership(_token)),
      );
      final result = controller.releaseMembership();
      channel.incoming.add(_directory(mine: _membership('fixture-new-token')));
      expect(await result, LobbyReleaseResult.changed);
      expect(controller.occupiedRoomCode, '4162');
    });

    test('unconfirmed when the socket drops first', () async {
      final repository = _FakeRepository();
      final controller = _make(repository);
      final channel = await _live(
        controller,
        repository,
        _directory(mine: _membership(_token)),
      );
      final result = controller.releaseMembership();
      await channel.incoming.close();
      expect(await result, LobbyReleaseResult.unconfirmed);
      expect(controller.occupiedRoomCode, '4162');
      expect(controller.canReleaseMembership, isFalse);
    });

    test('unconfirmed without recovery support', () async {
      final repository = _FakeRepository();
      final controller = _make(repository);
      await _live(
        controller,
        repository,
        _directory(mine: _membership(_token), recovery: false),
      );
      expect(controller.canReleaseMembership, isFalse);
      expect(
        await controller.releaseMembership(),
        LobbyReleaseResult.unconfirmed,
      );
    });
  });

  test('dispose closes the channel and the repository', () async {
    final repository = _FakeRepository();
    final controller = LobbyController(
      const [_game],
      origin: Uri.https('example.test'),
      repository: repository,
    );
    final channel = await _live(controller, repository);
    controller.dispose();
    expect(channel.closed, isTrue);
    expect(repository.closed, isTrue);
  });
}
