import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/room/domain/room_repository.dart';
import 'package:touhouonline/features/room/presentation/room_chat.dart';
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

const _other = Game(
  id: 'th10',
  number: '10',
  title: '東方風神録',
  subtitle: 'Mountain of Faith',
  category: BookCategory.windows,
  nameOrder: 1,
  multiplayer: true,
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
  Future<NativeRoomBuild?> Function(Game)? readRoomBuild,
  Future<String?> Function(String)? identityTicket,
}) {
  final repository = _FakeRepository();
  final controller = RoomController(
    relay: (
      endpoint: Uri.parse('ws://127.0.0.1:9/relay'),
      origin: Uri.parse('http://127.0.0.1:9'),
      member: 'fixture-member-id',
      products: {
        'th06mp': _game,
        'th10mp': _other,
        if (request.game != _game && request.game != _other)
          request.game.multiplayerProduct: request.game,
      },
    ),
    request: request,
    repository: repository,
    identityTicket: identityTicket,
    clientId: _me,
    readRoomBuild: readRoomBuild,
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

void _state(_FakeChannel channel, Map<String, Object?> room) =>
    channel.incoming.add({'type': 'state', 'room': room});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'room fields preserve flat indices across game-specific choices',
    () async {
      final games = await Game.load();
      MultiplayerRules rules(String id) =>
          games.singleWhere((game) => game.id == id).multiplayerRules!;
      final support = rules('th11').loadoutChoices(4, 'en').toList();
      expect(support.first.labels.keys, [1, 4]);
      expect(support.last.title, 'Support');
      expect(support.last.labels.keys, [3, 4, 5]);
      final spirits = rules('th17').loadoutChoices(5, 'ja').toList();
      expect(spirits.first.labels.keys, [2, 5, 8]);
      expect(spirits.last.labels.keys, [3, 4, 5]);
      expect(rules('th05').loadoutChoices(0, 'zh-CN').single.labels.keys, [
        0,
        1,
        2,
        3,
      ]);
      expect(rules('th09').loadoutFields, isEmpty);
      expect(rules('th075').loadoutFields, isEmpty);
    },
  );

  test('only an acknowledged local loadout can become ready', () async {
    final game = (await Game.load()).singleWhere((game) => game.id == 'th06');
    final input = Completer<RoomInput?>();
    final (:controller, :repository) = _make(
      request: RoomRequest(game: game, code: '4157'),
      readInput: (_, {required restrictMovement}) => input.future,
    );
    final channel = await _open(controller, repository);
    final build = (generation: 'a' * 64, webRtc: true);
    Map<String, Object?> roster(int index, {bool ready = false}) => {
      ..._room(),
      'seats': [
        {..._participant(_me), 'loadout': index, 'ready': ready},
        {..._participant('peer'), 'ready': true},
      ],
    };
    _state(channel, roster(1));
    await _settle();
    expect(controller.setLoadout(-1), isFalse);
    expect(controller.setLoadout(4), isFalse);
    expect(controller.setLoadout(1), isFalse);
    final preparing = controller.prepareNativeGame(build);
    expect(controller.setLoadout(3), isTrue);
    expect(controller.setLoadout(2), isFalse);
    input.complete((movementMode: 'joystick', touchEnabled: false));
    await preparing;
    _state(channel, roster(1, ready: true));
    await _settle();
    expect(controller.loadout, 3);
    expect(controller.canStart, isFalse);
    await controller.prepareNativeGame(build);
    expect(channel.of('set-ready'), isEmpty);
    expect(channel.of('start'), isEmpty);
    expect(channel.of('set-loadout').single, {
      'type': 'set-loadout',
      'loadout': 3,
    });
    _state(channel, roster(3));
    await _settle();
    expect(controller.loadoutPending, isFalse);
    expect(controller.setLoadout(2), isTrue);
    channel.incoming.add({'type': 'error', 'error': 'invalid loadout'});
    await _settle();
    expect(controller.loadout, 3);
    expect(controller.canChangeLoadout, isTrue);
    _state(channel, _room(spectators: [_me]));
    await _settle();
    expect(controller.setLoadout(1), isFalse);
    _state(channel, {
      ...roster(3),
      'phase': 'starting',
      'startSerial': 1,
      'runtimeGeneration': build.generation,
    });
    await _settle();
    expect(controller.setLoadout(0), isFalse);
    expect(channel.of('set-loadout'), hasLength(2));
  });

  group('program verification before starting', () {
    const instance = '25cc41c9-00be-4ff8-adab-873f65451499';
    final generation = 'a' * 64;
    final build = (generation: generation, webRtc: true);
    Map<String, Object?> room({bool ready = true, int version = 4}) => {
      ..._room(),
      'seats': [
        {..._participant(_me), 'ready': ready},
        {..._participant('fixture-peer'), 'ready': true},
      ],
      'roomInstance': instance,
      'settingsVersion': version,
      'startSerial': 2,
    };
    Map<String, Object?> challenge(String id) => {
      'type': 'verify-program',
      'id': id,
      'roomInstance': instance,
      'serial': 3,
      'settingsVersion': 4,
      'runtimeGeneration': generation,
    };

    Future<({RoomController controller, _FakeChannel channel})> ready(
      Future<NativeRoomBuild?> Function(Game) read, {
      bool supported = true,
      Game game = _other,
    }) async {
      final (:controller, :repository) = _make(
        request: RoomRequest(game: game, code: '4157'),
        readRoomBuild: read,
      );
      final channel = await _open(controller, repository);
      channel.incoming.add({
        'type': 'state',
        'room': room(ready: false),
        'roomDirectory': {'programCheck': supported, 'runReturn': true},
      });
      await _settle();
      await controller.prepareNativeGame(build);
      final sent = channel.of('set-ready').single;
      expect(sent['runtimeGeneration'], generation);
      expect(sent['programCheck'], supported ? true : null);
      _state(channel, room());
      await _settle();
      return (controller: controller, channel: channel);
    }

    for (final id in ['th11', 'th12', 'th15', 'th17']) {
      test('$id rechecks the prepared program on every start', () async {
        final products = jsonDecode(
          File('assets/game_catalog.json').readAsStringSync(),
        ) as List;
        final game = products
            .cast<Map<String, dynamic>>()
            .map(Game.fromJson)
            .singleWhere((game) => game.id == id);
        var installed = build;
        final (:channel, :controller) = await ready((selected) async {
          expect(selected.multiplayerProduct, game.multiplayerProduct);
          return installed;
        }, game: game);
        // The Relay includes measurement defaults even for games without
        // startup probes. Echoing predictionReserve then rejects the start.
        _state(channel, {
          ...room(),
          'adonisMode': 1,
          'inputDelay': 4,
          'inputDelayAuto': false,
          'predictionReserve': 2,
        });
        await _settle();
        expect(controller.actOnPreparedSeat(), isTrue);
        expect(channel.of('start').single, {
          'type': 'start',
          'adonisMode': 1,
          'inputDelay': 4,
          if (id != 'th17') ...{
            'inputDelayAuto': false,
            'predictionReserve': 2,
          },
        });
        channel.incoming.add(challenge('still-installed'));
        await _settle();
        installed = (generation: 'b' * 64, webRtc: true);
        channel.incoming.add(challenge('replaced'));
        await _settle();
        expect(channel.of('program-checked'), [
          {'type': 'program-checked', 'id': 'still-installed', 'ok': true},
          {'type': 'program-checked', 'id': 'replaced', 'ok': false},
        ]);
        expect(controller.snapshot!.waiting, isTrue);
      });
    }

    test('older relays use the original ready protocol', () async {
      final (:channel, :controller) = await ready(
        (_) async => fail('unexpected program check'),
        supported: false,
      );
      channel.incoming.add(challenge('request-1'));
      await _settle();
      expect(channel.of('program-checked'), isEmpty);
      expect(controller.canStart, isTrue);
    });

    test('only a failed start can cancel its own pending gameplay path', () async {
      final (:channel, :controller) = await ready((_) async => build);
      void start(int serial) {
        channel.incoming.add({
          'type': 'start',
          'serial': serial,
          'room': {
            ...room(),
            'startSerial': serial,
            'runtimeGeneration': generation,
            'phase': 'starting',
          },
        });
      }

      start(3);
      await _settle();
      controller.gameReturned(2, launchFailed: true);
      expect(channel.of('run-returned'), isEmpty);
      controller.gameReturned(3, launchFailed: true);
      controller.gameReturned(3, launchFailed: true);
      expect(channel.of('run-returned').single, {
        'type': 'run-returned',
        'serial': 3,
        'launchFailed': true,
      });
      _state(channel, {...room(), 'startSerial': 3});
      await _settle();
      start(4);
      await _settle();
      controller.gameReturned(4);
      expect(channel.of('run-returned').last, {
        'type': 'run-returned',
        'serial': 4,
      });
    });

    test('a failed preview never reports an unstarted run', () async {
      final (:channel, :controller) = await ready((_) async => build);
      expect(controller.snapshot?.waiting, isTrue);
      controller.bindNativeGame(2);
      controller.unbindNativeGame(2, returned: false, launchFailed: true);
      expect(channel.of('run-returned'), isEmpty);
    });

    for (final (phase, supported, observer) in [
      ('starting', true, false),
      ('running', true, false),
      ('starting', false, false),
      ('starting', true, true),
    ]) {
      test(
        'native process failure in $phase, programCheck $supported, observer $observer',
        () async {
          final (:channel, :controller) = await ready(
            (_) async => build,
            supported: supported,
          );
          channel.incoming.add({
            'type': 'start',
            'serial': 3,
            'room': {
              ...room(),
              'startSerial': 3,
              'runtimeGeneration': generation,
              'phase': phase,
              if (observer) ...{
                'seats': [_participant('other'), _participant('fixture-peer')],
                'spectators': [_participant(_me)],
              },
            },
          });
          await _settle();
          expect(controller.snapshot?.phase, phase);
          expect(controller.localSeat, observer ? null : 0);
          controller.bindNativeGame(3);
          void reportFailure(int run) => controller.unbindNativeGame(
            run,
            returned: false,
            launchFailed: true,
          );

          reportFailure(2);
          expect(channel.of('run-returned'), isEmpty);
          reportFailure(3);
          reportFailure(3);
          expect(channel.of('run-returned'), [
            if (!observer)
              {
                'type': 'run-returned',
                'serial': 3,
                if (phase == 'starting' && supported) 'launchFailed': true,
              },
          ]);
        },
      );
    }

    test('a ready host can request a check after losing the local build', () async {
      final (:channel, :controller) = await ready((_) async => null);
      expect(controller.actOnPreparedSeat(), isTrue);
      expect(channel.of('start'), hasLength(1));
      channel.incoming.add(challenge('after-removal'));
      await _settle();
      expect(channel.of('program-checked').single['ok'], isFalse);
      _state(channel, room(ready: false, version: 5));
      await _settle();
      expect(controller.actOnPreparedSeat(), isFalse);
      expect(channel.of('start'), hasLength(1));
    });

    test('withdrawing readiness does not need a working native build', () async {
      final (:channel, :controller) = await ready((_) async => null);
      _state(channel, {
        ...room(),
        'seats': [
          {..._participant(_me), 'ready': true},
          null,
        ],
      });
      await _settle();
      expect(controller.actOnPreparedSeat(), isTrue);
      expect(channel.of('set-ready').last['ready'], isFalse);
      expect(channel.of('start'), isEmpty);
    });

    for (final result in ['match', 'changed', 'missing', 'exception']) {
      test('reports $result only for this ready seat', () async {
        final (:channel, :controller) = await ready((game) async {
          expect(game.id, _other.id);
          return switch (result) {
            'match' => build,
            'changed' => (generation: 'b' * 64, webRtc: true),
            'missing' => null,
            _ => throw Exception('unavailable'),
          };
        });
        channel.incoming.add(challenge('request-1'));
        await _settle();
        expect(channel.of('program-checked').single, {
          'type': 'program-checked',
          'id': 'request-1',
          'ok': result == 'match',
        });
        expect(controller.snapshot!.waiting, isTrue);
      });
    }

    test('a different generation in the challenge cannot be substituted', () async {
      final (:channel, :controller) = await ready(
        (_) async => fail('unexpected read'),
      );
      channel.incoming.add({
        ...challenge('changed'),
        'runtimeGeneration': 'b' * 64,
      });
      await _settle();
      expect(channel.of('program-checked').single['ok'], isFalse);
      expect(controller.snapshot!.waiting, isTrue);
    });

    test('stale, mismatched and repeated checks do not read another program',
        () async {
      var reads = 0;
      final (:channel, :controller) = await ready((_) async {
        reads++;
        return build;
      });
      for (final wrong in [
        {'serial': 2},
        {'settingsVersion': 3},
        {'roomInstance': 'other'},
        {'id': ''},
      ]) {
        channel.incoming.add({...challenge('invalid'), ...wrong});
      }
      channel.incoming.add(challenge('valid'));
      channel.incoming.add(challenge('valid'));
      await _settle();
      expect(reads, 1);
      expect(channel.of('program-checked').single['id'], 'valid');
      expect(controller.canStart, isTrue);
    });

    for (final change in ['seat', 'settings', 'socket', 'ready', 'request']) {
      test('a late answer cannot outlive the $change', () async {
        final pending = Completer<NativeRoomBuild?>();
        final (:channel, :controller) = await ready((_) => pending.future);
        channel.incoming.add(challenge('old'));
        await _settle();
        switch (change) {
          case 'seat':
            _state(channel, {...room(), 'seats': [null, null]});
            _state(channel, room());
          case 'settings':
            _state(channel, room(version: 5));
          case 'socket':
            controller.refreshIdentity();
          case 'ready':
            _state(channel, room(ready: false));
            _state(channel, room());
          case 'request':
            channel.incoming.add(challenge('new'));
        }
        await _settle();
        pending.complete(build);
        await _settle();
        expect(
          channel.of('program-checked').map((answer) => answer['id']),
          change == 'request' ? ['new'] : isEmpty,
        );
      });
    }
  });

  test(
    'an invitation survives redirects and only requests the first seat once',
    () async {
      final (:controller, :repository) = _make(
        request: const RoomRequest(game: _game, code: '4157', autoSeat: true),
      );
      var channel = await _open(controller, repository);
      for (final product in ['th10mp', 'th06mp', 'th10mp']) {
        channel.incoming.add({
          'type': 'room-product',
          'product': product,
          'code': '4157',
        });
        await _settle();
        expect(
          repository.addresses.last.queryParameters['room'],
          '$product-4157',
        );
        channel = repository.channels.last;
        _state(channel, _room(seats: ['fixture-host-id', null]));
        await _settle();
        expect(
          channel.of('take-seat').map((m) => m['seat']),
          repository.channels.length == 2 ? [1] : isEmpty,
        );
      }
    },
  );

  const instance = 'a8f32c37-93fe-4a1f-87a8-66197e8912db';
  group('TH10 native restart', () {
    final version = 'a' * 64;
    Map<String, Object?> run(int serial, {bool watch = false}) => {
      ..._room(
        seats: [watch ? 'fixture-host-id' : _me, 'fixture-peer-id'],
        spectators: [if (watch) _me],
        phase: 'starting',
      ),
      'roomInstance': instance,
      'startSerial': serial,
      'settingsVersion': 4,
      'runtimeGeneration': version,
      if (serial > 5) 'restartFrom': serial - 1,
    };

    void host(Map<String, Object?> frame) =>
        NativeRoomPort.receiveFrame(jsonEncode(frame));
    Map<String, Object?> adopted(int serial, {bool watch = false}) => {
      'type': 'start',
      'serial': serial,
      'room': run(serial, watch: watch),
      'nativeRestart': true,
    };

    Future<({RoomController controller, _FakeRepository repository})> launch({
      bool watch = false,
    }) async {
      final session = _make(
        request: RoomRequest(game: _other, code: '4157', watch: watch),
        readRoomBuild: (_) async => null,
      );
      final controller = session.controller;
      final channel = await _open(controller, session.repository);
      final room = {...run(5, watch: watch), 'phase': 'running'};
      channel.incoming.add({
        'type': 'state',
        'roomHandoff': 1,
        'roomDirectory': {'runReturn': true, 'programCheck': true},
        'room': room,
      });
      channel.incoming.add({
        'type': watch ? 'spectator-start' : 'start',
        'serial': 5,
        'room': room,
      });
      await _settle();
      expect(controller.nativeGameStart(version)?['run'], 5);
      controller.bindNativeGame(5);
      host({'type': 'room-game-ready', 'serial': 5});
      expect(channel.of('prepare-room-handoff'), hasLength(1));
      host(adopted(6));
      expect(controller.snapshot?.serial, 5, reason: 'no handoff ACK yet');
      host({
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      });
      await _settle();
      return session;
    }

    test('only the retained game can adopt a matching next run', () async {
      final (:controller, :repository) = await launch();
      host({...adopted(6), 'nativeRestart': false});
      host({...adopted(6), 'serial': 7});
      host(adopted(7));
      for (final change in [
        {'roomInstance': 'another-instance'},
        {'startSerial': 7},
        {'restartFrom': 3},
        {'settingsVersion': 5},
        {'runtimeGeneration': 'b' * 64},
        {'phase': 'lobby'},
        {
          'seats': [_participant(_me), _participant('another-client')],
        },
        {
          'seats': [_participant('fixture-peer-id'), _participant(_me)],
        },
        {
          'seats': [_participant(_me), null],
        },
      ]) {
        host({
          ...adopted(6),
          'room': {...run(6), ...change},
        });
        expect(controller.snapshot?.serial, 5, reason: '$change');
        expect(controller.connected, isTrue);
      }
      host(adopted(6));
      expect(controller.snapshot?.serial, 6);
      expect(controller.localSeat, 0);
      expect(controller.nativeGameStart(version), isNull);
      host({'type': 'room-game-disconnected', 'serial': 5});
      host({
        'type': 'state',
        'room': {...run(5), 'phase': 'lobby'},
      });
      host({
        'type': 'state',
        'room': {...run(6), 'phase': 'running'},
      });
      host(adopted(6));
      expect(controller.snapshot?.phase, 'running');
      expect(repository.channels, hasLength(1));
      host(adopted(7));
      expect(controller.snapshot?.serial, 7);
      controller.unbindNativeGame(6, returned: true);
      expect(controller.connected, isTrue, reason: 'not the process binding');
      host({
        'type': 'room-handoff-ready',
        'owner': 'lobby',
        'serial': 7,
        'ticket': 'b' * 43,
      });
      await _settle();
      expect(repository.channels, hasLength(2));
      final lobby = repository.channels.last;
      _state(lobby, {...run(7), 'phase': 'running'});
      lobby.incoming.add({
        'type': 'room-handoff-result',
        'owner': 'lobby',
        'ok': true,
        'serial': 7,
      });
      await _settle();
      controller.unbindNativeGame(5, returned: true);
      await _settle();
      expect(lobby.of('run-returned').single['serial'], 7);
      expect(controller.nativeGameStart(version), isNull);
    });

    test('late chat cannot cross a restart into the new round', () async {
      final (:controller, :repository) = await launch();
      final sent = <dynamic>[];
      NativeRoomPort.desktopSend = (payload) async {
        sent.add(jsonDecode(payload));
        return true;
      };
      addTearDown(() => NativeRoomPort.desktopSend = null);
      host(adopted(6));
      host(adopted(7));
      expect(controller.chat.phrase('wait', 6), isFalse);
      expect(controller.chat.phrase('wait', 7), isTrue);
      await _settle();
      expect(sent.single, {
        'type': 'quick-chat',
        'phrase': 'wait',
        'serial': 7,
      });
      expect(repository.channels, hasLength(1));
      controller.unbindNativeGame(5, returned: true);
    });

    for (final supported in [true, false]) {
      test(
        'startup failure returns the new run once, programCheck $supported',
        () async {
          final (:controller, :repository) = await launch();
          host(adopted(6));
          controller.unbindNativeGame(5, returned: false, launchFailed: true);
          controller.reconnect();
          await _settle();
          final lobby = repository.channels.last;
          lobby.incoming.add({
            'type': 'state',
            'roomDirectory': {'runReturn': true, 'programCheck': supported},
            'room': run(6),
          });
          _state(lobby, run(6));
          await _settle();
          expect(lobby.of('run-returned').single, {
            'type': 'run-returned',
            'serial': 6,
            if (supported) 'launchFailed': true,
          });
        },
      );
    }

    test('a spectator remains an observer and never reports a seat', () async {
      final (:controller, :repository) = await launch(watch: true);
      host(adopted(6));
      expect(controller.snapshot?.serial, 5);
      host(adopted(6, watch: true));
      expect(controller.snapshot?.serial, 6);
      expect(controller.localSeat, isNull);
      expect(controller.watching, isTrue);
      expect(controller.nativeGameStart(version), isNull);
      controller.unbindNativeGame(5, returned: true);
      controller.reconnect();
      await _settle();
      final lobby = repository.channels.last;
      _state(lobby, run(6, watch: true));
      await _settle();
      expect(lobby.of('run-returned'), isEmpty);
    });
  });

  test('only a product redirect can reset the settings counter', () async {
    final (:controller, :repository) = _make();
    final original = await _open(controller, repository);
    var channel = original;
    Map<String, Object?> lobby(int version, {int serial = 5}) => {
      ..._room(seats: ['fixture-host-id', _me]),
      'roomInstance': instance,
      'startSerial': serial,
      'settingsVersion': version,
    };

    _state(channel, lobby(4));
    await _settle();
    for (final product in ['th10mp', 'th06mp']) {
      channel.incoming.add({
        'type': 'room-product',
        'product': product,
        'code': '4157',
        'roomInstance': instance,
      });
      await _settle();
      channel = repository.channels.last;
      // The old socket cannot supply this product's first snapshot.
      _state(original, lobby(12));
      _state(channel, lobby(1, serial: 4));
      await _settle();
      expect(controller.connected, isFalse);
      expect(controller.snapshot!.settingsVersion, 4);
      if (product == 'th10mp') {
        // A retry before admission must still allow the new baseline.
        await channel.drop();
        controller.reconnect();
        await _settle();
        channel = repository.channels.last;
      }
      _state(channel, lobby(1));
      await _settle();
      expect(controller.connected, isTrue);
      expect(controller.snapshot!.settingsVersion, 1);
      expect(controller.localSeat, 1);

      _state(channel, lobby(4));
      _state(channel, lobby(1));
      await _settle();
      expect(controller.snapshot!.settingsVersion, 4);
      await channel.drop();
      controller.reconnect();
      await _settle();
      channel = repository.channels.last;
      _state(channel, lobby(1));
      await _settle();
      expect(controller.connected, isFalse);
      _state(channel, lobby(4));
      await _settle();
      expect(controller.connected, isTrue);
    }
  });

  test('a redirected invitation keeps the room instance through launch and handback', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    expect(repository.addresses.single.queryParameters, isNot(contains('roomInstance')));
    first.incoming.add({
      'type': 'room-product',
      'product': 'th10mp',
      'code': '4157',
      'roomInstance': instance,
    });
    await _settle();
    expect(repository.addresses.last.queryParameters['roomInstance'], instance);
    final channel = repository.channels.last;
    final generation = 'ab' * 32;
    final room = {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
      'startSerial': 1,
      'runtimeGeneration': generation,
      'roomInstance': instance,
    };
    channel.incoming.add({'type': 'state', 'room': room, 'roomHandoff': 1});
    channel.incoming.add({'type': 'start', 'room': room, 'serial': 1});
    await _settle();
    final launch = controller.nativeGameStart(generation)!;
    for (final key in ['signal', 'gameplay']) {
      final query = Uri.parse(launch[key] as String).queryParameters;
      expect(query['roomInstance'], instance);
      expect(query['room'], 'th10mp-4157');
    }
    controller.bindNativeGame(1);
    NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":1}');
    await channel.drop(code: 4008, reason: 'room handed off');
    NativeRoomPort.receiveFrame(
      '{"type":"room-handoff-result","owner":"game","serial":1,"ok":true}',
    );
    NativeRoomPort.receiveFrame(jsonEncode({
      'type': 'room-handoff-ready',
      'owner': 'lobby',
      'serial': 1,
      'ticket': 'a' * 43,
    }));
    await _settle();
    expect(repository.addresses.last.queryParameters['roomInstance'], instance);
    expect(repository.addresses.last.queryParameters['intent'], 'handoff');
    await repository.channels.last.drop();
  });

  for (final replacement in ['same product', 'redirect', 'missing instance']) {
    test('recovery never follows a reused code ($replacement)', () async {
      final (:controller, :repository) = _make(
        request: const RoomRequest(game: _game, code: '4157', watch: true),
      );
      final first = await _open(controller, repository);
      _state(first, {..._room(spectators: [_me]), 'roomInstance': instance});
      await _settle();
      await first.drop();
      controller.reconnect();
      await _settle();
      expect(repository.addresses.last.queryParameters['roomInstance'], instance);
      final channel = repository.channels.last;
      const otherInstance = '3ef73b98-3a6e-467a-b5c9-4e0309c390ec';
      if (replacement == 'redirect') {
        channel.incoming.add({
          'type': 'room-product',
          'product': 'th10mp',
          'code': '4157',
          'roomInstance': otherInstance,
        });
      } else {
        _state(channel, {
          ..._room(),
          if (replacement != 'missing instance') 'roomInstance': otherInstance,
        });
      }
      await _settle();
      expect(controller.connection, RoomConnection.closed);
      expect(controller.notice, RoomProblem.unavailable);
      expect(repository.channels, hasLength(2));
      expect(channel.sent, isEmpty);
    });
  }

  test('product redirect cycles still fail before admission', () async {
    final (:controller, :repository) = _make();
    await _open(controller, repository);
    for (final product in ['th10mp', 'th06mp']) {
      repository.channels.last.incoming.add({
        'type': 'room-product',
        'product': product,
        'code': '4157',
      });
      await _settle();
    }
    expect(controller.notice, RoomProblem.unavailableGame);
    expect(repository.channels, hasLength(2));
  });

  test(
    'a returned lobby socket can hand off the next run without disconnecting',
    () async {
      final (:controller, :repository) = _make();
      var channel = await _open(controller, repository);
      void fromGame(Map<String, Object> message) =>
          NativeRoomPort.receiveFrame(jsonEncode(message));
      for (final serial in [1, 2]) {
        final room = {
          ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
          'startSerial': serial,
        };
        channel.incoming.add({
          'type': 'state',
          'room': room,
          'roomHandoff': 1,
          'roomDirectory': {'runReturn': true},
        });
        await _settle();
        controller.bindNativeGame(serial);
        fromGame({'type': 'room-game-ready', 'serial': serial});
        expect(channel.of('prepare-room-handoff').single['serial'], serial);
        await channel.drop(code: 4008, reason: 'room handed off');
        fromGame({
          'type': 'room-handoff-result',
          'owner': 'game',
          'ok': true,
          'serial': serial,
        });
        expect(controller.connected, isTrue, reason: 'handoff of run $serial');
        if (serial == 2) {
          fromGame({
            'type': 'state',
            'room': {...room, 'phase': 'lobby', 'startSerial': 1},
          });
          expect(controller.snapshot?.serial, serial);
          expect(controller.snapshot?.waiting, isFalse);
        }
        fromGame({
          'type': 'room-handoff-ready',
          'owner': 'lobby',
          'serial': serial,
          'ticket': 'a' * 43,
        });
        await _settle();
        channel = repository.channels.last;
        expect(channel.of('complete-room-handoff').single['ticket'], 'a' * 43);
        _state(channel, room);
        channel.incoming.add({
          'type': 'room-handoff-result',
          'owner': 'lobby',
          'ok': true,
          'serial': serial,
        });
        await _settle();
        controller.unbindNativeGame(serial, returned: true);
        expect(channel.of('run-returned').single['serial'], serial);
        _state(channel, {...room, 'phase': 'lobby'});
        await _settle();
      }
      await channel.drop(code: 4008, reason: 'connection limit');
      expect(controller.notice, RoomProblem.connectionLimit);
    },
  );

  for (final finish in [false, true]) {
    test('game socket loss restores the same room (exiting: $finish)', () async {
      final (:controller, :repository) = _make();
      final channel = await _open(controller, repository);
      final room = {
        ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
        'startSerial': 5,
        'roomInstance': instance,
      };
      final current = {
        'type': 'state',
        'room': room,
        'roomHandoff': 1,
        'roomDirectory': {'runReturn': true},
      };
      channel.incoming.add(current);
      await _settle();
      controller.bindNativeGame(5);
      void fromGame(Map<String, Object> frame) =>
          NativeRoomPort.receiveFrame(jsonEncode(frame));
      fromGame({'type': 'room-game-ready', 'serial': 5});
      await channel.drop(code: 4008, reason: 'room handed off');
      fromGame({
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      });
      fromGame({'type': 'room-game-disconnected', 'serial': 4});
      expect(controller.connected, isTrue);
      fromGame({'type': 'room-game-disconnected', 'serial': 5});
      expect(controller.connection, RoomConnection.reconnecting);
      expect(controller.chat.phrase('wait', 5), isFalse);
      if (finish) controller.unbindNativeGame(5, returned: true);
      await Future<void>.delayed(const Duration(milliseconds: 1100));
      expect(repository.channels, hasLength(2));
      final retry = repository.channels.last;
      final query = repository.addresses.last.queryParameters;
      expect(query['roomInstance'], instance);
      expect(query['intent'], 'join');
      expect(query['lobby'], _me);
      retry.incoming.add(current);
      retry.incoming.add(current);
      await _settle();
      expect(controller.localSeat, 0);
      expect(retry.of('run-returned'), hasLength(finish ? 1 : 0));
      expect(retry.of('prepare-room-handoff'), hasLength(finish ? 0 : 1));
      expect(retry.of('start'), isEmpty);
      if (finish) return;
      final toGame = <dynamic>[];
      NativeRoomPort.desktopSend = (payload) async {
        toGame.add(jsonDecode(payload));
        return true;
      };
      addTearDown(() => NativeRoomPort.desktopSend = null);
      final offer = {
        'type': 'room-handoff-ready',
        'owner': 'game',
        'serial': 5,
        'ticket': 'b' * 43,
      };
      retry.incoming.add(offer);
      await _settle();
      expect(toGame.single, offer);
      await retry.drop(code: 4008, reason: 'room handed off');
      fromGame({
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      });
      expect(controller.chat.phrase('wait', 5), isTrue);
      expect(toGame.last['type'], 'quick-chat');
    });
  }

  testWidgets(
    'a slow game ACK cannot displace a spectator after relay transfer',
    (tester) async {
      final (:controller, :repository) = _make(
        request: const RoomRequest(game: _game, code: '4157', watch: true),
      );
      controller.start();
      await tester.pump();
      final first = repository.channels.single;
      final room = {
        ..._room(
          seats: ['fixture-host-id', 'fixture-peer-id'],
          spectators: [_me],
          phase: 'running',
        ),
        'startSerial': 5,
        'roomInstance': instance,
      };
      first.incoming.add({'type': 'state', 'room': room, 'roomHandoff': 1});
      await tester.pump();
      controller.bindNativeGame(5);
      NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":5}');
      expect(first.of('prepare-room-handoff').single['serial'], 5);
      final result = {
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      };
      first.incoming.add(result);
      await first.drop(code: 4008, reason: 'room handed off');
      await tester.pump(const Duration(seconds: 8));
      expect(repository.channels, hasLength(1));
      expect(controller.connected, isTrue);
      final offer = {
        'type': 'room-handoff-ready',
        'owner': 'lobby',
        'serial': 5,
        'ticket': 'a' * 43,
      };
      NativeRoomPort.receiveFrame(jsonEncode({...result, 'serial': 4}));
      NativeRoomPort.receiveFrame(jsonEncode(offer));
      await tester.pump();
      expect(repository.channels, hasLength(1));
      NativeRoomPort.receiveFrame(jsonEncode(result));
      NativeRoomPort.receiveFrame(jsonEncode(offer));
      await tester.pump();
      expect(repository.channels, hasLength(2));
      final returned = repository.channels.last;
      final query = repository.addresses.last.queryParameters;
      expect(query['intent'], 'handoff');
      expect(query['roomInstance'], instance);
      expect(returned.of('complete-room-handoff').single['ticket'], 'a' * 43);
      _state(returned, room);
      returned.incoming.add({...result, 'owner': 'lobby'});
      await tester.pump();
      controller.unbindNativeGame(5, returned: true);
      await tester.pump();
      expect(controller.watching, isTrue);
      expect(controller.localSeat, isNull);
      expect(returned.of('run-returned'), isEmpty);
      expect(repository.channels, hasLength(2));
    },
  );

  for (final gameFirst in [false, true]) {
    testWidgets('late transfer keeps the same seat (game first: $gameFirst)', (
      tester,
    ) async {
      final (:controller, :repository) = _make();
      controller.start();
      await tester.pump();
      final channel = repository.channels.single;
      channel.incoming.add({
        'type': 'state',
        'roomHandoff': 1,
        'room': {
          ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
          'startSerial': 5,
          'roomInstance': instance,
        },
      });
      await tester.pump();
      final toGame = <dynamic>[];
      NativeRoomPort.desktopSend = (payload) async {
        toGame.add(jsonDecode(payload));
        return true;
      };
      addTearDown(() => NativeRoomPort.desktopSend = null);
      controller.bindNativeGame(5);
      const ready = '{"type":"room-game-ready","serial":5}';
      NativeRoomPort.receiveFrame(ready);
      NativeRoomPort.receiveFrame(ready);
      expect(channel.of('prepare-room-handoff'), hasLength(1));
      channel.incoming.add({
        'type': 'room-handoff-ready',
        'owner': 'game',
        'serial': 5,
        'ticket': 'a' * 43,
      });
      await tester.pump();
      expect(toGame.single['ticket'], 'a' * 43);
      await tester.pump(const Duration(milliseconds: 6850));
      final result = {
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      };
      if (gameFirst) NativeRoomPort.receiveFrame(jsonEncode(result));
      channel.incoming.add(result);
      await channel.drop(code: 4008, reason: 'room handed off');
      NativeRoomPort.receiveFrame(ready);
      await tester.pump(const Duration(seconds: 2));
      expect(repository.channels, hasLength(1));
      expect(controller.localSeat, 0);
      expect(controller.chat.phrase('wait', 5), isTrue);
      if (!gameFirst) {
        expect(toGame, hasLength(1));
        NativeRoomPort.receiveFrame(jsonEncode(result));
      }
      await tester.pump();
      expect(toGame.map((row) => row['type']), [
        'room-handoff-ready',
        'quick-chat',
      ]);
      expect(controller.connected, isTrue);
      controller.unbindNativeGame(5, returned: true);
    });
  }

  for (final gameFirst in [false, true]) {
    testWidgets('transfer survives a lost close frame (game first: $gameFirst)', (
      tester,
    ) async {
      final (:controller, :repository) = _make();
      controller.start();
      await tester.pump();
      final channel = repository.channels.single;
      final room = {
        ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
        'startSerial': 5,
        'roomInstance': instance,
      };
      channel.incoming.add({'type': 'state', 'roomHandoff': 1, 'room': room});
      await tester.pump();
      final toGame = <dynamic>[];
      NativeRoomPort.desktopSend = (payload) async {
        toGame.add(jsonDecode(payload));
        return true;
      };
      addTearDown(() => NativeRoomPort.desktopSend = null);
      controller.bindNativeGame(5);
      NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":5}');
      final result = {
        'type': 'room-handoff-result',
        'owner': 'game',
        'serial': 5,
        'ok': true,
      };
      if (gameFirst) {
        NativeRoomPort.receiveFrame(jsonEncode(result));
        // An old launcher state still in transit cannot replace the game.
        _state(channel, {...room, 'phase': 'starting'});
      } else {
        channel.incoming.add({...result, 'serial': 4});
        channel.incoming.add({...result, 'owner': 'lobby'});
        channel.incoming.add({...result, 'ok': false});
        await tester.pump();
        expect(channel.isOpen, isTrue);
        channel.incoming.add(result);
      }
      await tester.pump();
      expect(controller.chat.phrase('wait', 5), isTrue);
      if (!gameFirst) expect(toGame, isEmpty);
      unawaited(channel.drop(code: 1006));
      await tester.pump();
      await tester.pump(const Duration(seconds: 2));
      if (!gameFirst) NativeRoomPort.receiveFrame(jsonEncode(result));
      await tester.pump();
      expect(repository.channels, hasLength(1));
      expect(controller.connected, isTrue);
      expect(controller.snapshot!.phase, 'running');
      expect(channel.of('quick-chat'), isEmpty);
      expect(toGame.single['type'], 'quick-chat');
      controller.unbindNativeGame(5, returned: true);
    });
  }

  for (final action in ['timely', 'expired', 'retry']) {
    testWidgets('handoff forwards only pending room text ($action)', (
      tester,
    ) async {
      final (:controller, :repository) = _make();
      controller.start();
      await tester.pump();
      final channel = repository.channels.single;
      channel.incoming.add({
        'type': 'state',
        'roomHandoff': 1,
        'room': {
          ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
          'startSerial': 5,
        },
      });
      channel.incoming.add({
        'type': 'chat-status',
        'registered': true,
        'authorId': 'fixture-author',
      });
      final toGame = <dynamic>[];
      NativeRoomPort.desktopSend = (payload) async {
        toGame.add(jsonDecode(payload));
        return true;
      };
      addTearDown(() => NativeRoomPort.desktopSend = null);
      await tester.pump();
      controller.bindNativeGame(5);
      NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":5}');
      await channel.drop(code: 4008, reason: 'room handed off');
      expect(controller.chat.sendText('first', 5), isTrue);
      expect(controller.chat.busy, isTrue);
      if (action != 'timely') {
        await tester.pump(const Duration(seconds: 14));
        expect(controller.chat.busy, isFalse);
        expect(controller.chat.result, RoomChatResult.timeout);
        if (action == 'retry') {
          expect(controller.chat.sendText('second', 5), isTrue);
        }
      }
      NativeRoomPort.receiveFrame(
        '{"type":"room-handoff-result","owner":"game","serial":5,"ok":true}',
      );
      await tester.pump();
      expect(toGame.map((row) => row['text']), [
        if (action == 'timely') 'first',
        if (action == 'retry') 'second',
      ]);
      if (action != 'expired') {
        expect(controller.chat.busy, isTrue);
        NativeRoomPort.receiveFrame(
          '{"type":"chat-result","action":"free-chat","ok":true}',
        );
        expect(controller.chat.result, isNull);
      }
      expect(controller.chat.busy, isFalse);
      controller.unbindNativeGame(5, returned: true);
    });
  }

  for (final state in ['transferred', 'slow', 'declined', 'busy', 'returned']) {
    testWidgets('room handoff after a $state attempt', (tester) async {
      final (:controller, :repository) = _make();
      controller.start();
      await tester.pump();
      final channel = repository.channels.single;
      final room = {
        ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
        'startSerial': 5,
        'roomInstance': instance,
      };
      channel.incoming.add({'type': 'state', 'room': room, 'roomHandoff': 1});
      await tester.pump();
      controller.bindNativeGame(5);
      const ready = '{"type":"room-game-ready","serial":5}';
      const refused = '{"type":"room-handoff-result","serial":5,"ok":false}';
      void offers(int n) =>
          expect(channel.of('prepare-room-handoff'), hasLength(n));
      NativeRoomPort.receiveFrame(ready);
      NativeRoomPort.receiveFrame(ready);
      offers(1);
      switch (state) {
        case 'transferred':
          await channel.drop(code: 4008, reason: 'room handed off');
          await tester.pump(const Duration(seconds: 8));
          expect(repository.channels, hasLength(1));
          NativeRoomPort.receiveFrame(refused);
          expect(controller.connection, RoomConnection.reconnecting);
          await tester.pump(const Duration(seconds: 1));
          expect(repository.addresses.last.queryParameters['intent'], 'join');
          expect(repository.channels, hasLength(2));
          _state(repository.channels.last, room);
          await tester.pump();
        case 'slow':
          channel.incoming.add({
            'type': 'room-handoff-result',
            'ok': false,
            'code': 'unavailable',
          });
          await tester.pump();
          NativeRoomPort.receiveFrame(
            '{"type":"room-handoff-result","serial":4,"ok":false}',
          );
          NativeRoomPort.receiveFrame(
            '{"type":"room-handoff-result","serial":5,"ok":true,"owner":"lobby"}',
          );
          await tester.pump(const Duration(seconds: 8));
          offers(1);
          NativeRoomPort.receiveFrame(ready);
          offers(2);
        case 'declined':
          NativeRoomPort.receiveFrame(refused);
          await tester.pump(const Duration(seconds: 5));
          offers(1);
          await tester.pump(const Duration(seconds: 1));
          offers(2);
          NativeRoomPort.receiveFrame(refused);
          await tester.pump(const Duration(seconds: 30));
          offers(2);
          NativeRoomPort.receiveFrame(ready);
          offers(3);
          await tester.pump(const Duration(seconds: 8));
          NativeRoomPort.receiveFrame(refused);
          offers(4);
        case 'busy':
          expect(
            controller.chat.report((
              client: 'fixture-peer-id',
              id: 1,
              author: 'peer',
              name: 'P2',
              text: 'report',
              phrase: null,
              spectator: false,
            ), ''),
            isTrue,
          );
          NativeRoomPort.receiveFrame(refused);
          await tester.pump(const Duration(seconds: 22));
          offers(1);
          expect(controller.chat.busy, isTrue);
          await tester.pump(const Duration(seconds: 2));
          expect(controller.chat.busy, isFalse);
          offers(2);
        case 'returned':
          NativeRoomPort.receiveFrame(refused);
      }
      expect(controller.connected, isTrue);
      controller.unbindNativeGame(5, returned: false);
      if (state == 'returned') {
        await tester.pump(const Duration(seconds: 7));
        offers(1);
      }
    });
  }

  test('identity refresh waits for the game to return its room', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    final room = {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
      'startSerial': 5,
    };
    first.incoming.add({
      'type': 'state',
      'room': room,
      'roomHandoff': 1,
      'roomDirectory': {'runReturn': true},
    });
    await _settle();
    controller.bindNativeGame(5);
    NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":5}');
    controller.refreshIdentity();
    await _settle();
    expect(first.closed, isFalse, reason: 'handoff is still pending');
    await first.drop(code: 4008, reason: 'room handed off');
    NativeRoomPort.receiveFrame(
      '{"type":"room-handoff-result","owner":"game","serial":5,"ok":true}',
    );
    controller.refreshIdentity();
    await _settle();
    expect(repository.channels, hasLength(1));
    expect(controller.ownsRoom, isTrue);
    NativeRoomPort.receiveFrame(
      jsonEncode({
        'type': 'room-handoff-ready',
        'owner': 'lobby',
        'serial': 5,
        'ticket': 'a' * 43,
      }),
    );
    await _settle();
    final returned = repository.channels.last;
    expect(repository.addresses.last.queryParameters['intent'], 'handoff');
    _state(returned, room);
    returned.incoming.add({
      'type': 'room-handoff-result',
      'owner': 'lobby',
      'serial': 5,
      'ok': true,
    });
    await _settle();
    controller.unbindNativeGame(5, returned: true);
    await _settle();
    expect(returned.of('run-returned').single['serial'], 5);
    expect(returned.closed, isTrue);
    expect(repository.channels, hasLength(3), reason: 'one identity refresh');
    expect(repository.addresses.last.queryParameters['intent'], 'join');
    _state(repository.channels.last, {...room, 'phase': 'lobby'});
    await _settle();
    expect(controller.ownsRoom, isTrue);
    expect(repository.channels.last.of('run-returned'), isEmpty);
  });

  test('a delayed account reply stays with its original lobby socket', () async {
    final ticket = Completer<String?>();
    final (:controller, :repository) = _make(
      identityTicket: (_) => ticket.future,
    );
    final channel = await _open(controller, repository);
    final toGame = <String>[];
    NativeRoomPort.desktopSend = (frame) async {
      toGame.add(frame);
      return true;
    };
    addTearDown(() => NativeRoomPort.desktopSend = null);
    channel.incoming.add({
      'type': 'state',
      'roomHandoff': 1,
      'accountChallenge': 'fixture',
      'room': {
        ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
        'startSerial': 1,
      },
    });
    await _settle();
    controller.bindNativeGame(1);
    NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":1}');
    await channel.drop(code: 4008, reason: 'room handed off');
    NativeRoomPort.receiveFrame(
      '{"type":"room-handoff-result","owner":"game","serial":1,"ok":true}',
    );
    ticket.complete('fixture-reply');
    await _settle();
    expect(channel.of('account-nickname'), isEmpty);
    expect(toGame, isEmpty);
  });

  test('late input preparation does not ready the next run', () async {
    final decision = Completer<RoomInput?>();
    final (:controller, :repository) = _make(
      readInput: (_, {required restrictMovement}) => decision.future,
    );
    final channel = await _open(controller, repository);
    final room = _room(seats: [_me, 'fixture-peer-id']);
    _state(channel, {...room, 'startSerial': 1});
    await _settle();
    final prepare = controller.prepareNativeGame((
      generation: 'ae' * 32,
      webRtc: true,
    ));
    _state(channel, {...room, 'startSerial': 2, 'phase': 'running'});
    _state(channel, {...room, 'startSerial': 2});
    await _settle();
    decision.complete((movementMode: 'joystick', touchEnabled: false));
    await prepare;
    expect(channel.of('resource-progress'), isEmpty);
    expect(channel.of('set-ready'), isEmpty);
  });

  group('choosing another open seat', () {
    Map<String, Object?> three({int local = 0, int? occupied}) => {
      ..._room(
        seats: [
          for (var index = 0; index < 3; index++)
            index == local ? _me : (index == occupied ? 'peer-8765' : null),
        ],
      ),
      'playerCount': 3,
    };
    const input = (movementMode: 'joystick', touchEnabled: false);

    for (final change in ['none', 'first taken', 'last taken', 'stand', 'watch']) {
      test('use the last open seat during one input check ($change)', () async {
        var reads = 0;
        final loading = Completer<RoomInput?>();
        final (:controller, :repository) = _make(
          readInput: (_, {required restrictMovement}) {
            reads++;
            return loading.future;
          },
        );
        final channel = await _open(controller, repository);
        _state(channel, three());
        await _settle();
        final first = controller.takeSeat(1);
        final last = controller.takeSeat(2);
        // Occupied and out-of-range buttons do not replace a valid click.
        await controller.takeSeat(0);
        await controller.takeSeat(3);
        switch (change) {
          case 'first taken':
            _state(channel, three(occupied: 1));
          case 'last taken':
            _state(channel, three(occupied: 2));
            _state(channel, three());
          case 'stand':
            controller.standUp();
          case 'watch':
            controller.spectate();
        }
        await _settle();
        loading.complete(input);
        await Future.wait([first, last]);
        expect(reads, 1);
        final attempt = channel.of('take-seat');
        if (change == 'none' || change == 'first taken') {
          expect(attempt.single['seat'], 2);
        } else {
          expect(attempt, isEmpty);
        }
      });
    }

    test('only retry the latest destination after a movement change', () async {
      final (:controller, :repository) = _make(
        readInput: (_, {required restrictMovement}) async => (
          movementMode: restrictMovement ? 'touch' : 'touch-unlimited',
          touchEnabled: true,
        ),
      );
      final channel = await _open(controller, repository);
      _state(channel, three());
      await _settle();
      await controller.takeSeat(1);
      await controller.takeSeat(2);
      for (final seat in [1, 2]) {
        channel.incoming.add({
          'type': 'error',
          'code': 'movement-policy',
          'seat': seat,
        });
      }
      await _settle();
      final attempts = channel.of('take-seat');
      expect(attempts.map((message) => message['seat']), [1, 2, 2]);
      expect(attempts.last['movementMode'], 'touch');
    });

    for (final count in [3, 4, 5, 6]) {
      for (final early in [false, true]) {
        test(
          'last of $count clicks survives earlier seat updates (early: $early)',
          () async {
            final loading = Completer<RoomInput?>();
            var reads = 0;
            final (:controller, :repository) = _make(
              readInput: (_, {required restrictMovement}) =>
                  ++reads == count ? loading.future : Future.value(input),
            );
            final channel = await _open(controller, repository);
            _state(channel, three());
            await _settle();
            final targets = [for (var i = 0; i < count; i++) 1 + i % 2];
            for (final seat in targets.take(count - 1)) {
              await controller.takeSeat(seat);
            }
            final last = controller.takeSeat(targets.last);
            for (final seat in targets.take(count - 1)) {
              if (early && !loading.isCompleted && seat == targets.last) {
                _state(channel, three(local: seat));
                await _settle();
                loading.complete(input);
                await last;
              }
              // A duplicate roster is not a new acknowledgement.
              _state(channel, three(local: seat));
              _state(channel, three(local: seat));
              await _settle();
            }
            if (!loading.isCompleted) loading.complete(input);
            await last;
            expect(
              channel.of('take-seat').map((message) => message['seat']),
              targets,
            );
            _state(channel, three(local: targets.last));
            await _settle();
            expect(controller.localSeat, targets.last);
          },
        );
      }
    }

    for (final cancel in ['taken', 'stand', 'cancel input', 'started']) {
      test('do not retake a cancelled third choice ($cancel)', () async {
        final loading = Completer<RoomInput?>();
        var reads = 0;
        final (:controller, :repository) = _make(
          readInput: (_, {required restrictMovement}) =>
              ++reads == 3 ? loading.future : Future.value(input),
        );
        final channel = await _open(controller, repository);
        _state(channel, three());
        await _settle();
        await controller.takeSeat(1);
        await controller.takeSeat(2);
        final last = controller.takeSeat(1);
        _state(channel, three(local: 1));
        await _settle();
        if (cancel == 'stand') controller.standUp();
        if (cancel == 'taken') _state(channel, three(local: 2, occupied: 1));
        if (cancel == 'started') {
          _state(channel, {
            ...three(local: 1),
            'phase': 'starting',
            'startSerial': 1,
          });
        }
        await _settle();
        _state(channel, three(local: 2));
        await _settle();
        loading.complete(cancel == 'cancel input' ? null : input);
        await last;
        expect(channel.of('take-seat').map((message) => message['seat']), [
          1,
          2,
        ]);
      });
    }

    test('a taken intermediate seat leaves the last choice satisfied', () async {
      final loading = Completer<RoomInput?>();
      var reads = 0;
      final (:controller, :repository) = _make(
        readInput: (_, {required restrictMovement}) =>
            ++reads == 3 ? loading.future : Future.value(input),
      );
      final channel = await _open(controller, repository);
      _state(channel, three());
      await _settle();
      await controller.takeSeat(1);
      await controller.takeSeat(2);
      final last = controller.takeSeat(1);
      _state(channel, three(local: 1, occupied: 2));
      await _settle();
      _state(channel, three(local: 1));
      await _settle();
      loading.complete(input);
      await last;
      expect(channel.of('take-seat').map((message) => message['seat']), [1, 2]);
    });

    test('only the last repeated seat refusal retries restricted input', () async {
      final (:controller, :repository) = _make(
        readInput: (_, {required restrictMovement}) async => (
          movementMode: restrictMovement ? 'touch' : 'touch-unlimited',
          touchEnabled: true,
        ),
      );
      final channel = await _open(controller, repository);
      _state(channel, three());
      await _settle();
      for (final seat in [1, 2, 1]) {
        await controller.takeSeat(seat);
      }
      for (final seat in [1, 2, 1]) {
        expect(channel.of('take-seat'), hasLength(3));
        channel.incoming.add({
          'type': 'error',
          'code': 'movement-policy',
          'seat': seat,
        });
        await _settle();
      }
      final attempts = channel.of('take-seat');
      expect(attempts.map((message) => message['seat']), [1, 2, 1, 1]);
      expect(attempts.last['movementMode'], 'touch');
    });

    test('a prior seat can be confirmed while checking the next choice', () async {
      final loading = Completer<RoomInput?>();
      var reads = 0;
      final (:controller, :repository) = _make(
        readInput: (_, {required restrictMovement}) =>
            ++reads == 1 ? Future.value(input) : loading.future,
      );
      final channel = await _open(controller, repository);
      _state(channel, three());
      await _settle();
      await controller.takeSeat(1);
      final last = controller.takeSeat(2);
      _state(channel, three(local: 1));
      await _settle();
      expect(controller.localSeat, 1);
      loading.complete(input);
      await last;
      expect(channel.of('take-seat').map((message) => message['seat']), [1, 2]);
      _state(channel, three(local: 2));
      await _settle();
      expect(controller.localSeat, 2);
    });
  });

  test('a delayed seat request cannot undo a switch to spectator', () async {
    final input = Completer<RoomInput?>();
    final (:controller, :repository) = _make(
      readInput: (_, {required restrictMovement}) => input.future,
    );
    final channel = await _open(controller, repository);
    _state(channel, _room());
    await _settle();
    final taking = controller.takeSeat(1);
    controller.spectate();
    expect(channel.of('spectate'), hasLength(1));
    _state(channel, _room(spectators: [_me]));
    await _settle();
    input.complete((movementMode: 'joystick', touchEnabled: false));
    await taking;
    expect(channel.of('take-seat'), isEmpty);
    expect(controller.watching, isTrue);
  });

  test('a seat vacated twice requires a fresh request', () async {
    final oldInput = Completer<RoomInput?>();
    final newInput = Completer<RoomInput?>();
    final reads = [oldInput, newInput];
    final (:controller, :repository) = _make(
      readInput: (_, {required restrictMovement}) => reads.removeAt(0).future,
    );
    final channel = await _open(controller, repository);
    _state(channel, _room());
    await _settle();
    final first = controller.takeSeat(1);
    _state(channel, _room(seats: [null, 'other-player']));
    _state(channel, _room());
    await _settle();
    final second = controller.takeSeat(1);
    oldInput.completeError(Exception('previous seat request'));
    await first;
    expect(controller.notice, isNull);
    // The stale failure cannot release the input check. A later click
    // changes the destination without opening a third check.
    await controller.takeSeat(0);
    newInput.complete((movementMode: 'touch', touchEnabled: true));
    await second;
    expect(channel.of('take-seat').single['seat'], 0);
    expect(channel.of('take-seat').single['movementMode'], 'touch');
  });

  for (final change in ['difficulty', 'restored', 'visibility']) {
    test('delayed native ready follows the rules at click ($change)', () async {
      final input = Completer<RoomInput?>();
      final (:controller, :repository) = _make(
        request: const RoomRequest(game: _other, code: '4157'),
        readInput: (_, {required restrictMovement}) => input.future,
      );
      final channel = await _open(controller, repository);
      final seated = _room(seats: ['fixture-host-id', _me]);
      final initial = {...seated, 'settingsVersion': 2};
      _state(channel, initial);
      await _settle();
      final build = (generation: 'ab' * 32, webRtc: true);
      final ready = controller.prepareNativeGame(build);
      if (change == 'visibility') {
        _state(channel, {...initial, 'visibility': 'private'});
      } else {
        _state(channel, {...seated, 'difficulty': 2, 'settingsVersion': 3});
        if (change == 'restored') {
          _state(channel, {...seated, 'settingsVersion': 4});
        }
        _state(channel, initial); // obsolete roster cannot rewind the version
      }
      await _settle();
      input.complete((movementMode: 'touch', touchEnabled: true));
      await ready;
      if (change != 'visibility') {
        expect(channel.of('resource-progress'), isEmpty);
        expect(channel.of('set-ready'), isEmpty);
        await controller.prepareNativeGame(build);
      }
      expect(channel.of('set-ready').single['settingsVersion'], switch (change) {
        'visibility' => 2,
        'difficulty' => 3,
        _ => 4,
      });
    });
  }

  test('standing up invalidates pending ready and movement even on reseat', () async {
    final input = Completer<RoomInput?>();
    final (:controller, :repository) = _make(
      readInput: (_, {required restrictMovement}) => input.future,
    );
    final channel = await _open(controller, repository);
    final seated = _room(seats: ['fixture-host-id', _me]);
    _state(channel, seated);
    await _settle();
    final ready = controller.prepareNativeGame((
      generation: 'ab' * 32,
      webRtc: true,
    ));
    final change = controller.refreshMovement();
    controller.standUp();
    _state(channel, _room(seats: ['fixture-host-id', null]));
    _state(channel, seated);
    await _settle();
    input.complete((movementMode: 'touch', touchEnabled: true));
    await Future.wait([ready, change]);
    expect(channel.of('resource-progress'), isEmpty);
    expect(channel.of('set-ready'), isEmpty);
    expect(channel.of('movement'), isEmpty);
    await controller.refreshMovement();
    expect(channel.of('movement').single['movementMode'], 'touch');
  });

  test('peer updates leave the pending local seat request intact', () async {
    final input = Completer<RoomInput?>();
    final (:controller, :repository) = _make(
      readInput: (_, {required restrictMovement}) => input.future,
    );
    final channel = await _open(controller, repository);
    _state(channel, _room());
    await _settle();
    final taking = controller.takeSeat(1);
    _state(channel, _room(seats: ['fixture-host-id', null]));
    await _settle();
    input.complete((movementMode: 'joystick', touchEnabled: false));
    await taking;
    expect(channel.of('take-seat').single['seat'], 1);
  });

  for (final (number, settings) in const [
    ('01', {'ballCount': 9}),
    ('02', {
      'disableCheatMovement': true,
      'disableFocus': true,
      'rapidFire': false,
      'initialSpares': 0,
      'initialBombs': 1,
      'challengeMode': true,
      'challengeKeepBullets': true,
    }),
    ('03', {'disableFocus': false, 'showHitboxes': true}),
    ('04', {'initialSpares': 5, 'initialBombs': 0, 'challengeMode': true}),
    ('05', {'initialSpares': 1, 'initialBombs': 3}),
  ]) {
    test('TH$number keeps its room rules for players and spectators', () async {
      final measured = number == '05';
      final game = Game(
        id: 'th$number',
        number: number,
        title: 'TH$number',
        subtitle: '',
        category: BookCategory.pc98,
        nameOrder: 0,
        multiplayer: true,
        multiplayerRules: MultiplayerRules(
          product: 'th${number}mp',
          playerCounts: const [2],
          difficulties: const ['Easy', 'Normal'],
          challengeMode: settings.containsKey('challengeMode'),
          timing: (
            rollback: number != '01',
            measuredStartup: measured,
            runtimeTiming: !measured,
            manualDelayLimit: measured ? 9 : 8,
          ),
        ),
      );
      final (:controller, :repository) = _make(
        request: RoomRequest(game: game, code: '4157'),
      );
      var channel = await _open(controller, repository);
      final generation = 'af' * 32;
      final timing = {
        'adonisMode': 1,
        'inputDelay': measured ? 3 : 0,
      };
      const defaults = {'inputDelayAuto': false, 'predictionReserve': 1};
      _state(channel, {
        ..._room(),
        ...settings,
        ...timing,
        ...defaults,
        'seats': [
          for (final id in [_me, 'fixture-peer-id'])
            {..._participant(id), 'ready': true},
        ],
      });
      await _settle();
      await controller.prepareNativeGame((generation: generation, webRtc: true));
      expect(channel.of('start').single, {
        'type': 'start',
        ...timing,
        if (measured) ...defaults,
      });

      Future<Map> start(
        int serial,
        Map<String, Object?> rules, {
        bool watch = false,
      }) async {
        channel.incoming.add({
          'type': watch ? 'spectator-start' : 'start',
          'serial': serial,
          'room': {
            ..._room(
              seats: [watch ? 'fixture-host-id' : _me, 'fixture-peer-id'],
              spectators: [if (watch) _me],
              phase: watch ? 'running' : 'starting',
            ),
            'startSerial': serial,
            'runtimeGeneration': generation,
            ...rules,
            if (watch) 'spectatorTimeline': true,
          },
        });
        await _settle();
        final launch = controller.nativeGameStart(generation)!;
        expect(launch['spectator'], watch);
        final room = launch['room'] as Map;
        for (final entry in rules.entries) {
          if (entry.value == null) {
            expect(room, isNot(contains(entry.key)));
          } else {
            expect(room, containsPair(entry.key, entry.value));
          }
        }
        expect(room['spectatorTimeline'], watch ? true : isNull);
        return room;
      }

      await start(1, settings);
      await start(2, {
        ...settings,
        if (number == '02') 'rapidFire': true,
      }, watch: true);
      if (number != '02') return;
      await start(3, {
        'rapidFire': null,
        'disableCheatMovement': false,
        'initialBombs': 0,
        'initialSpares': null,
      });
      _state(channel, {..._room(), 'startSerial': 3});
      channel.incoming.add({
        'type': 'room-product',
        'product': 'th10mp',
        'code': '4157',
      });
      await _settle();
      expect(controller.nativeGameStart(generation), isNull);
      channel = repository.channels.last;
      final switched = await start(4, {'disableCheatMovement': true});
      expect(switched, isNot(contains('initialBombs')));
      expect(switched, isNot(contains('rapidFire')));
    });
  }

  test('a native launch keeps the chapter rule but uses the latest spectator count', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    final generation = 'fa' * 32;
    final starting = {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
      'startSerial': 1,
      'runtimeGeneration': generation,
      'chapterThreshold': 1750000,
    };
    channel.incoming.add({'type': 'start', 'serial': 1, 'room': starting});
    await _settle();
    Map<String, dynamic> launch() =>
        controller.nativeGameStart(generation)!['room'] as Map<String, dynamic>;
    expect(launch()['chapterThreshold'], 1750000);
    expect(launch()['spectatorCount'], 0);
    _state(channel, {
      ...starting,
      'phase': 'running',
      'chapterThreshold': 1250000,
      'spectators': [_participant('first-observer'), _participant('second-observer')],
    });
    await _settle();
    expect(launch()['chapterThreshold'], 1750000);
    expect(launch()['spectatorCount'], 2);
  });

  test('a versus launch restores the nine rules of its own run', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    final generation = '45' * 32;
    const rules = [0, 2, 1, 3, 3, 1, 1, 17, 34];
    for (final serial in [1, 2]) {
      channel.incoming.add({
        'type': 'start',
        'serial': serial,
        'room': {
          ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
          'runtimeGeneration': generation,
          'startSerial': serial,
          if (serial == 1) 'th19Rules': rules,
        },
      });
      await _settle();
      final launch = controller.nativeGameStart(generation)!;
      expect((launch['room'] as Map)['th19Rules'], serial == 1 ? rules : null);
      controller.gameReturned(serial);
    }
  });

  test('a disconnected seat uses only its own admission binding', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    final room = _room(seats: ['fixture-host-id', _me]);
    first.incoming.add({
      'type': 'state',
      'room': room,
      'roomDirectory': {'recoveryToken': 'original'},
    });
    _state(first, room); // Shared updates have no private fields.
    await _settle();
    expect(controller.disconnectedSeat, isNull);
    await first.drop();
    expect(controller.disconnectedSeat?.current.token, 'original');
    expect(controller.disconnectedSeat?.previous, isNull);

    controller.reconnect();
    await _settle();
    final second = repository.channels.last;
    _state(second, room); // No token from an older Relay.
    await _settle();
    await second.drop();
    expect(controller.disconnectedSeat, isNull);
  });

  test('a redirect cannot reuse the previous title binding', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    final room = _room(seats: ['fixture-host-id', _me]);
    first.incoming.add({
      'type': 'state',
      'room': room,
      'roomDirectory': {'recoveryToken': 'original'},
    });
    first.incoming.add({
      'type': 'room-product',
      'product': 'th10mp',
      'code': '4157',
    });
    await _settle();
    expect(controller.game, _other);
    expect(controller.disconnectedSeat, isNull);
    final second = repository.channels.last;
    second.incoming.add({
      'type': 'state',
      'room': room,
      'roomDirectory': {'recoveryToken': 'fresh-token'},
    });
    await _settle();
    await second.drop();
    expect(controller.disconnectedSeat?.current, (
      product: 'th10mp',
      code: '4157',
      token: 'fresh-token',
    ));
    expect(controller.disconnectedSeat?.previous, (
      product: 'th06mp',
      code: '4157',
      token: 'original',
    ));

    controller.reconnect();
    await _settle();
    final third = repository.channels.last;
    third.incoming.add({
      'type': 'state',
      'room': room,
      'roomDirectory': {'recoveryToken': 'replacement'},
    });
    await _settle();
    await third.drop();
    expect(controller.disconnectedSeat?.current.token, 'replacement');
    expect(controller.disconnectedSeat?.previous, isNull);
  });

  test('a missed start resumes only a seated player on the matching build', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    final generation = 'ca' * 32;
    final room = _room(seats: ['fixture-host-id', _me]);
    _state(first, {...room, 'startSerial': 1});
    await _settle();
    await first.drop();
    controller.reconnect();
    await _settle();
    final channel = repository.channels.last;
    final starting = {
      ...room,
      'phase': 'starting',
      'startSerial': 2,
      'runtimeGeneration': generation,
      'inputDelay': 3,
    };
    _state(channel, starting);
    await _settle();
    expect(controller.nativeGameStart('bb' * 32), isNull);
    final start = controller.nativeGameStart(generation)!;
    expect(start['seat'], 1);
    expect(start['run'], 2);
    expect((start['room'] as Map)['inputDelay'], 3);
    controller.gameReturned(2);
    _state(channel, starting);
    await _settle();
    expect(controller.nativeGameStart(generation), isNull);
  });

  for (final (scenario, phase, seats) in [
    ('changed seat', 'starting', [_me, 'fixture-host-id']),
    ('already running', 'running', ['fixture-host-id', _me]),
  ]) {
    test('a reconnect snapshot cannot launch a game if $scenario', () async {
      final (:controller, :repository) = _make();
      final first = await _open(controller, repository);
      _state(first, _room(seats: ['fixture-host-id', _me]));
      await _settle();
      await first.drop();
      controller.reconnect();
      await _settle();
      _state(repository.channels.last, {
        ..._room(seats: seats, phase: phase),
        'startSerial': 1,
        'runtimeGeneration': 'ab' * 32,
      });
      await _settle();
      expect(controller.connected, isTrue);
      expect(controller.nativeGameStart('ab' * 32), isNull);
    });
  }

  test('late snapshots cannot reopen a finished run or replace its successor', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    final generation = 'ab' * 32;
    final first = {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
      'startSerial': 1,
      'runtimeGeneration': generation,
    };
    channel.incoming.add({'type': 'start', 'serial': 1, 'room': first});
    await _settle();
    expect(controller.nativeGameStart(generation)?['run'], 1);

    final lobby = {...first, 'phase': 'lobby'};
    _state(channel, lobby);
    await _settle();
    for (final type in ['state', 'start', 'spectator-start']) {
      channel.incoming.add({'type': type, 'serial': 1, 'room': first});
      await _settle();
      expect(controller.snapshot?.waiting, isTrue, reason: type);
      expect(controller.nativeGameStart(generation), isNull);
    }

    channel.incoming.add({
      'type': 'start',
      'serial': 2,
      'room': {...first, 'startSerial': 2},
    });
    _state(channel, lobby);
    await _settle();
    expect(controller.nativeGameStart(generation)?['run'], 2);
  });

  test('old start and waiting notices cannot replace a newer run', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    final generation = 'ab' * 32;
    final current = {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'starting'),
      'startSerial': 2,
      'runtimeGeneration': generation,
    };
    final old = {
      ..._room(seats: ['fixture-host-id', 'fixture-peer-id'], spectators: [_me], phase: 'running'),
      'startSerial': 1,
      'runtimeGeneration': generation,
    };
    channel.incoming.add({'type': 'start', 'serial': 2, 'room': current});
    await _settle();
    expect(controller.nativeGameStart(generation)?['run'], 2);
    for (final type in ['spectator-start', 'spectator-waiting']) {
      channel.incoming.add({
        'type': type,
        'serial': 2,
        'room': {...old, 'startSerial': 2},
      });
      await _settle();
      expect(controller.localSeat, 0);
      expect(controller.nativeGameStart(generation)?['run'], 2);
    }
    for (final type in ['spectator-start', 'spectator-waiting', 'start']) {
      for (final serial in [1, 2]) {
        channel.incoming.add({'type': type, 'serial': serial, 'room': old});
        await _settle();
        expect(controller.snapshot?.serial, 2, reason: type);
        expect(controller.localSeat, 0);
        expect(controller.nativeGameStart(generation)?['run'], 2);
      }
    }
  });

  for (final cancelled in [false, true]) {
    test('offline title switch honors watch choice (left: $cancelled)', () async {
      final (:controller, :repository) = _make(
        request: const RoomRequest(game: _game, code: '4157', watch: true),
      );
      final first = await _open(controller, repository);
      _state(first, {..._room(spectators: [_me]), 'roomInstance': instance});
      await _settle();
      if (cancelled) {
        // The player leaves just before a redirect based on the old roster.
        controller.stopSpectating();
        expect(first.of('leave-spectator'), hasLength(1));
      } else {
        // Relay has removed this disconnected spectator before switching.
        await first.drop();
        controller.reconnect();
        await _settle();
      }
      repository.channels.last.incoming.add({
        'type': 'room-product',
        'product': 'th10mp',
        'code': '4157',
        'roomInstance': instance,
        'spectator': cancelled,
      });
      await _settle();
      final moved = repository.channels.last;
      _state(moved, {..._room(), 'roomInstance': instance});
      await _settle();
      expect(moved.of('spectate'), hasLength(cancelled ? 0 : 1));
      expect(moved.of('take-seat'), isEmpty);
      if (cancelled) controller.spectate();
      expect(moved.of('spectate'), hasLength(1));
    });
  }

  test('a confirmed seat supersedes an earlier invitation to watch', () async {
    final (:controller, :repository) = _make(
      request: const RoomRequest(game: _game, code: '4157', watch: true),
    );
    final first = await _open(controller, repository);
    _state(first, _room(spectators: [_me]));
    await _settle();
    await controller.takeSeat(1);
    expect(first.of('take-seat'), hasLength(1));

    Future<_FakeChannel> resume(Map<String, Object?> room) async {
      await repository.channels.last.drop();
      controller.reconnect();
      await _settle();
      final channel = repository.channels.last;
      _state(channel, room);
      await _settle();
      return channel;
    }

    // The seat confirmation arrives as the reconnect snapshot.
    final retained = await resume(_room(seats: ['fixture-host-id', _me]));
    expect(controller.localSeat, 1);
    expect(retained.of('spectate'), isEmpty);
    // A longer interruption releases the seat without reviving the old invite.
    final expired = await resume(_room(seats: ['fixture-host-id', null]));
    expect(controller.localSeat, isNull);
    expect(expired.of('spectate'), isEmpty);
    expect(expired.of('take-seat'), isEmpty);
  });

  test('reconnect retries a spectator departure lost before confirmation', () async {
    final (:controller, :repository) = _make();
    final first = await _open(controller, repository);
    final watching = {
      ..._room(spectators: [_me], phase: 'running'),
      'startSerial': 1,
    };
    _state(first, watching);
    await _settle();
    controller.stopSpectating();
    expect(first.of('leave-spectator'), hasLength(1));
    await first.drop();
    await _settle();
    controller.reconnect();
    await _settle();
    await _settle();
    final second = repository.channels.last;
    _state(second, watching);
    _state(second, watching);
    await _settle();
    expect(second.of('leave-spectator'), hasLength(1));
    expect(second.of('spectate'), isEmpty);
    expect(controller.watchReady, isFalse);
  });

  test('a spectator needs a new admission after leaving mid-run', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    final generation = 'ab' * 32;
    final playing = {
      ..._room(seats: ['fixture-host-id', 'fixture-peer-id'], phase: 'running'),
      'startSerial': 1,
      'runtimeGeneration': generation,
    };
    final watching = {
      ...playing,
      'spectators': [_participant(_me)],
    };
    _state(channel, watching);
    await _settle();
    expect(controller.watchReady, isFalse);
    channel.incoming.add({'type': 'spectator-start', 'serial': 2, 'room': watching});
    await _settle();
    expect(controller.watchReady, isFalse);
    channel.incoming.add({'type': 'spectator-start', 'serial': 1, 'room': watching});
    await _settle();
    expect(controller.nativeGameStart(generation)?['spectator'], isTrue);
    controller.stopSpectating();
    expect(controller.watchReady, isFalse);
    expect(controller.nativeGameStart(generation), isNull);
    for (final state in [watching, playing]) {
      _state(channel, state);
      channel.incoming.add({'type': 'spectator-start', 'serial': 1, 'room': watching});
      await _settle();
      expect(controller.watchReady, isFalse);
      expect(controller.nativeGameStart(generation), isNull);
    }
    expect(controller.watching, isFalse);
    controller.spectate();
    _state(channel, watching);
    await _settle();
    expect(controller.watchReady, isFalse);
    expect(controller.nativeGameStart(generation), isNull);
    channel.incoming.add({'type': 'spectator-start', 'serial': 1, 'room': watching});
    await _settle();
    expect(controller.nativeGameStart(generation)?['spectator'], isTrue);
  });

  test('a retired room cannot detach the next room with the same serial', () async {
    final previous = _make();
    final current = _make();
    for (final session in [previous, current]) {
      final channel = await _open(session.controller, session.repository);
      channel.incoming.add({
        'type': 'state',
        'roomHandoff': 1,
        'room': {
          ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
          'startSerial': 1,
        },
      });
      await _settle();
      session.controller.bindNativeGame(1);
    }
    previous.controller.unbindNativeGame(1, returned: true);
    NativeRoomPort.receiveFrame('{"type":"room-game-ready","serial":1}');
    expect(previous.repository.channels.single.of('prepare-room-handoff'), isEmpty);
    expect(current.repository.channels.single.of('prepare-room-handoff'), hasLength(1));
  });

  test('a late game exit cannot rejoin a room that has expired', () async {
    final (:controller, :repository) = _make();
    final channel = await _open(controller, repository);
    _state(channel, {
      ..._room(seats: [_me, 'fixture-peer-id'], phase: 'running'),
      'startSerial': 1,
    });
    await _settle();
    controller.bindNativeGame(1);
    await channel.drop(code: 4004, reason: 'expired');
    controller.unbindNativeGame(1, returned: true);
    await _settle();
    expect(controller.notice, RoomProblem.expired);
    expect(repository.channels, hasLength(1));
  });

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

    channel.incoming.add({
      'type': 'spectator-start',
      'serial': 1,
      'room': {
        ..._room(
          seats: ['fixture-host-id', 'fixture-peer-id'],
          spectators: [_me],
          phase: 'running',
        ),
        'startSerial': 1,
      },
    });
    await _settle();
    final live = controller.phase as RoomLive;
    expect(live.role, isA<RoomSpectating>());
    expect(live.watchReady, isTrue);
    expect(controller.watching, isTrue);

    channel.incoming.add({
      'type': 'spectator-waiting',
      'serial': 1,
      'room': {
        ..._room(spectators: [_me], phase: 'running'),
        'startSerial': 1,
      },
    });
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
