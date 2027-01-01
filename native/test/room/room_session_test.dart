import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/room/data/room_socket.dart';
import 'package:touhouonline/features/lobby/domain/lobby_models.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_directory.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/room/domain/room_repository.dart';
import 'package:touhouonline/features/room/presentation/room_controller.dart';
import 'package:touhouonline/features/room/presentation/room_session.dart';
import 'package:touhouonline/features/room/presentation/room_chat.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:uuid/uuid.dart';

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
  id: 'th07',
  number: '07',
  title: '東方妖々夢',
  subtitle: 'Perfect Cherry Blossom',
  category: BookCategory.windows,
  nameOrder: 1,
  multiplayer: true,
);

Future<void> _until(
  Listenable service,
  bool Function() check,
  String stage,
) async {
  if (check()) return;
  final done = Completer<void>();
  void listener() {
    if (!done.isCompleted && check()) done.complete();
  }

  service.addListener(listener);
  try {
    await done.future.timeout(
      const Duration(seconds: 8),
      onTimeout: () => throw StateError('未观察到 $stage'),
    );
  } finally {
    service.removeListener(listener);
  }
}

const _ticketKey = 'isolated-room-test-credential-fixture';

String _ticket(String challenge) {
  final body = base64Url
      .encode(
        utf8.encode(
          jsonEncode([
            challenge,
            '灵梦',
            DateTime.now()
                .add(const Duration(seconds: 30))
                .millisecondsSinceEpoch,
            'fixture-user',
            'fixture-session',
            {'username': 'fixture', 'avatar': '4e65c008de4b549d'},
          ]),
        ),
      )
      .replaceAll('=', '');
  final signature = Hmac(
    sha256,
    utf8.encode(_ticketKey),
  ).convert(utf8.encode('room-nickname-v1:$body'));
  return '$body.${base64Url.encode(signature.bytes).replaceAll('=', '')}';
}

Future<Map<String, Object?>> _readJson(HttpRequest request) async =>
    (jsonDecode(await utf8.decoder.bind(request).join()) as Map)
        .cast<String, Object?>();

class _RoomConnection implements RoomRepository, RoomChannel {
  final events = StreamController<Map<String, dynamic>>.broadcast(sync: true);
  final sent = <Map<String, Object>>[];
  _RoomConnection? successor;

  @override
  Stream<Map<String, dynamic>> get frames => events.stream;
  @override
  bool get isOpen => true;
  @override
  int? closeCode;
  @override
  String? closeReason;
  @override
  Future<RoomChannel> connect(Uri address, {required String origin}) async =>
      successor ?? this;
  @override
  void send(Map<String, Object> frame) => sent.add(frame);
  @override
  Future<void> close({bool leave = false}) async {}
}

// Lose a single start notification, then let the real Relay handle the
// reconnect. It sends the current snapshot and does not replay start.
class _DropStart extends SocketRoomRepository {
  bool dropped = false;

  @override
  Future<RoomChannel> connect(Uri address, {required String origin}) async {
    final live = await super.connect(address, origin: origin);
    if (dropped) return live;
    return _FilteredChannel(live, live.frames.where((frame) {
      if (frame['type'] != 'start' || frame['serial'] != 2) return true;
      dropped = true;
      unawaited(live.close());
      return false;
    }));
  }
}

// Keep sending over the real connection while only this player's delivery
// is delayed. The host can then confirm each move separately.
class _DelayedReplies extends SocketRoomRepository {
  late RoomChannel channel;
  Future<void>? gate;

  @override
  Future<RoomChannel> connect(Uri address, {required String origin}) async {
    final live = await super.connect(address, origin: origin);
    channel = live;
    return _FilteredChannel(live, live.frames.asyncMap((frame) async {
      if (gate case final wait?) await wait;
      return frame;
    }));
  }
}

class _FilteredChannel implements RoomChannel {
  _FilteredChannel(this.live, this.frames);

  final RoomChannel live;
  @override
  final Stream<Map<String, dynamic>> frames;
  @override
  int? get closeCode => live.closeCode;
  @override
  String? get closeReason => live.closeReason;
  @override
  bool get isOpen => live.isOpen;
  @override
  void send(Map<String, Object> frame) => live.send(frame);
  @override
  Future<void> close({bool leave = false}) => live.close(leave: leave);
}

/// Exercise both launcher sockets against Relay. A local WebSocket stands in
/// for the game process on the same handoff channel as RoomHost.
Future<void> _playTwoRuns(
  RoomSession host,
  RoomSession guest,
  String origin,
) async {
  final build = (generation: 'cb' * 32, webRtc: true);
  for (final run in [1, 2]) {
    await host.prepareNativeGame(build);
    await guest.prepareNativeGame(build);
    await _until(host, () => host.canStart, '两席准备第 $run 局');
    await host.prepareNativeGame(build);
    for (final player in [host, guest]) {
      await _until(
        player,
        () => player.nativeGameStart(build.generation) != null,
        '第 $run 局开始',
      );
      expect(player.snapshot!.serial, run);
      expect(player.nativeGameStart('ff' * 32), isNull);
    }
    final launch = host.nativeGameStart(build.generation)!;
    final url = Uri.parse(launch['gameplay'] as String);
    final offer = Completer<String>();
    final gameConnected = Completer<void>();
    final returned = Completer<void>();
    final game = SocketRoomRepository();
    RoomChannel? socket;
    NativeRoomPort.desktopSend = (payload) async {
      final frame = jsonDecode(payload);
      if (frame['type'] == 'room-handoff-ready') {
        offer.complete(frame['ticket'] as String);
      } else {
        socket!.send((frame as Map).cast<String, Object>());
      }
      return true;
    };
    host.bindNativeGame(run);
    try {
      NativeRoomPort.receiveFrame(
        jsonEncode({'type': 'room-game-ready', 'serial': run}),
      );
      final ticket = await offer.future.timeout(const Duration(seconds: 3));
      socket = await game.connect(
        url.replace(
          queryParameters: {
            'room': url.queryParameters['room'],
            'member': url.queryParameters['member'],
            'roomInstance': url.queryParameters['roomInstance'],
            'lobby': launch['client'],
            'intent': 'handoff',
          },
        ),
        origin: origin,
      );
      socket.frames.listen((frame) {
        NativeRoomPort.receiveFrame(jsonEncode(frame));
        if (frame['type'] != 'room-handoff-result') return;
        expect(frame['ok'], isTrue);
        if (frame['owner'] == 'game') gameConnected.complete();
        if (frame['owner'] == 'lobby') returned.complete();
      });
      socket.send({'type': 'complete-room-handoff', 'ticket': ticket});
      await gameConnected.future.timeout(const Duration(seconds: 3));
      if (run == 2) {
        // Account changes must not take the room away from the game.
        host.refreshIdentity();
        await Future<void>.delayed(Duration.zero);
        expect(host.connected, isTrue);
        host.gameReturned(1);
        // The previous process can still write to its pipe. A stale ready,
        // disconnect or chat cannot claim the second invocation.
        final count = host.chat.messages.length;
        for (final frame in [
          {'type': 'room-game-ready', 'serial': 1},
          {'type': 'room-game-disconnected', 'serial': 1},
          {
            'type': 'quick-chat',
            'serial': 1,
            'room': url.queryParameters['room'],
            'clientId': host.snapshot!.seats[1]!.id,
            'seat': 1,
            'phrase': 'nice',
          },
        ]) {
          NativeRoomPort.receiveFrame(jsonEncode(frame));
        }
        host.unbindNativeGame(1, returned: true);
        expect(host.chat.messages, hasLength(count));
        expect(host.snapshot!.serial, 2);
        expect(host.connected, isTrue);
        expect(host.chat.phrase('wait', run), isTrue);
        await _until(
          guest.chat,
          () => guest.chat.messages.lastOrNull?.phrase == 'wait',
          '第二局通过游戏连接发言',
        );
        expect(guest.chat.messages.last.phrase, 'wait');
      }
      final previous = host.snapshot;
      socket.send({
        'type': 'prepare-room-handoff',
        'owner': 'lobby',
        'serial': run,
      });
      await returned.future.timeout(const Duration(seconds: 3));
      await _until(
        host,
        () => host.connected && host.snapshot != previous,
        '第 $run 局大厅重新接管',
      );
    } finally {
      host.unbindNativeGame(run, returned: true);
      NativeRoomPort.desktopSend = null;
      await socket?.close();
      game.close();
    }
    guest.gameReturned(run);
    await _until(
      host,
      () => host.connected && host.snapshot!.waiting,
      '第 $run 局房主回房',
    );
    await _until(guest, () => guest.snapshot!.waiting, '第 $run 局客人回房');
    expect(host.ownsRoom, isTrue);
    expect(guest.localSeat, 1);
    expect(host.snapshot!.options.private, isTrue);
    if (run == 1) {
      guest.refreshIdentity();
      await _until(guest, () => !guest.connected, '临时断开');
      await _until(guest, () => guest.connected, '原席重连');
      expect(guest.localSeat, 1);
    }
  }
}

void main() {
  final network = HttpOverrides.current;
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = network;

  test('UDP-only preparation follows seats, cancels stale readiness and keeps spectators', () async {
    final connection = _RoomConnection();
    final room = RoomController(
      relay: (
        endpoint: Uri.parse('wss://relay.example/room'),
        origin: Uri.https('example.com'),
        member: 'member-test',
        products: {_game.multiplayerProduct: _game},
      ),
      request: const RoomRequest(game: _game, code: '0104'),
      repository: connection,
      clientId: 'client-test',
      readInput: (_, {required restrictMovement}) async =>
          (movementMode: 'joystick', touchEnabled: false),
    );
    addTearDown(() async {
      room.dispose();
      await connection.events.close();
    });
    room.start();
    await Future<void>.delayed(Duration.zero);
    final generation = 'ab' * 32;
    final build = (generation: generation, webRtc: false);
    var serial = 4;
    void update({bool peerNative = false, bool ready = false,
        bool start = false, int players = 2, bool watch = false}) {
      if (start) serial++;
      connection.events.add({
        'type': start ? (watch ? 'spectator-start' : 'start') : 'state',
        'serial': serial,
        'roomDirectory': {'runReturn': true},
        'room': {
          'playerCount': players,
          'phase': start ? 'starting' : 'lobby',
          'startupRoutes': ['auto', 'direct', 'turn', 'unknown'],
          'startSerial': serial,
          'runtimeGeneration': generation,
          'seats': [
            {'clientId': watch ? 'other-user' : 'client-test', 'ready': ready, 'nativeRuntime': true},
            {'clientId': 'other-test', 'ready': true, if (peerNative) 'nativeRuntime': true},
            if (players == 3) {'clientId': 'third-user', 'nativeRuntime': true},
          ],
          'spectators': [{'clientId': watch ? 'client-test' : 'viewer-test'}],
        },
      });
    }

    update();
    expect(room.canChooseStartupRoute, isTrue);
    room.setStartupRoute('unknown');
    expect(connection.sent, isEmpty);
    room.setStartupRoute('turn');
    expect(connection.sent.single, {'type': 'startup-route', 'route': 'turn'});
    connection.sent.clear();
    update(peerNative: true);
    expect(room.canChooseStartupRoute, isFalse);
    update();
    await room.prepareNativeGame(build);
    expect(room.canChooseStartupRoute, isFalse);
    expect(room.notice, RoomProblem.webRtcRequired);
    expect(connection.sent, isEmpty);
    update(peerNative: true);
    expect(room.notice, isNull);
    await room.prepareNativeGame(build);
    expect(connection.sent.last['ready'], isTrue);
    update(peerNative: true, ready: true);
    expect(room.canStart, isTrue);
    update(ready: true);
    expect(room.notice, RoomProblem.webRtcRequired);
    update(ready: true);
    expect(room.canStart, isFalse);
    expect(connection.sent.where((m) => m['ready'] == false), hasLength(1));
    expect(room.localSeat, 0);
    update(ready: true, start: true);
    expect(room.nativeGameStart(generation), isNull);
    expect(room.notice, RoomProblem.webRtcRequired);
    expect(connection.sent.last, {'type': 'run-returned', 'serial': 5});
    update(players: 3, peerNative: true);
    await room.prepareNativeGame(build);
    expect(room.notice, RoomProblem.webRtcRequired);
    update(watch: true, start: true);
    expect(room.nativeGameStart(generation)?['spectator'], true);
    update();
    await room.prepareNativeGame((generation: generation, webRtc: true));
    expect(connection.sent.last['ready'], true);
    expect(room.notice, isNull);
  });

  test('native handoff binds the run without forwarding the Flutter account ticket', () async {
    const game = Game(
      id: 'th09',
      number: '09',
      title: '東方花映塚',
      subtitle: 'Phantasmagoria of Flower View',
      category: BookCategory.windows,
      nameOrder: 0,
      multiplayer: true,
      multiplayerRules: MultiplayerRules(
        product: 'th09mp',
        playerCounts: [2],
        difficulties: ['Easy', 'Normal', 'Hard', 'Lunatic'],
      ),
    );
    final connection = _RoomConnection();
    final room = RoomController(
      relay: (
        endpoint: Uri.parse('wss://relay.example/room?track=test#discard'),
        origin: Uri.https('example.com'),
        member: 'member-test',
        products: {game.multiplayerProduct: game},
      ),
      request: const RoomRequest(game: game, code: '0104'),
      repository: connection,
      clientId: 'client-test',
      identityTicket: (challenge) async {
        expect(challenge, 'challenge-test');
        return 'room-account-ticket';
      },
      readInput: (_, {required restrictMovement}) async =>
          (movementMode: 'joystick', touchEnabled: false),
    );
    addTearDown(() async {
      room.dispose();
      await connection.events.close();
    });
    room.start();
    await Future<void>.delayed(Duration.zero);
    final generation = 'ab' * 32;
    final snapshot = {
      'playerCount': 2,
      'phase': 'lobby',
      'seats': [
        {'clientId': 'client-test', 'loadout': 0},
        {'clientId': 'other-test', 'loadout': 1},
      ],
    };
    connection.events.add({
      'type': 'state',
      'room': snapshot,
      'accountChallenge': 'challenge-test',
      'roomDirectory': {'runReturn': true},
      'roomHandoff': 1,
    });
    await Future<void>.delayed(Duration.zero);
    expect(connection.sent.single, {
      'type': 'account-nickname',
      'ticket': 'room-account-ticket',
    });
    await room.prepareNativeGame((generation: generation, webRtc: null));
    expect(connection.sent.last['runtimeGeneration'], generation);
    expect(connection.sent.last['nativeRuntime'], isTrue);
    connection.events.add({
      'type': 'start',
      'serial': 5,
      'room': {
        ...snapshot,
        'phase': 'starting',
        'startSerial': 5,
        'replayOrigin': 'https://relay.example',
        'runtimeGeneration': generation,
        'difficulty': 3,
        'inputDelay': 4,
        'predictionReserve': 2,
      },
    });
    expect(room.nativeGameStart('ba' * 32), isNull);
    final launch = room.nativeGameStart(generation)!;
    expect(jsonEncode(launch), isNot(contains('room-account-ticket')));
    expect(launch['replayOrigin'], 'https://example.com');
    final signal = Uri.parse(launch['signal'] as String);
    expect(signal.hasFragment, isFalse);
    expect(signal.queryParameters['run'], '5');
    expect(signal.queryParameters['track'], 'test');
    expect(signal.queryParameters['signal'], '1');
    expect(launch['room'], {
      'runtimeGeneration': generation,
      'difficulty': 3,
      'inputDelay': 4,
      'predictionReserve': 2,
      'spectatorCount': 0,
      'seats': [
        {'loadout': 0},
        {'loadout': 1},
      ],
    });
    final running = {...snapshot, 'phase': 'running', 'startSerial': 5};
    connection.events.add({'type': 'state', 'room': running});
    const port = MethodChannel('touhouonline/native-game-room');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    final toGame = <Object?>[];
    messenger.setMockMethodCallHandler(port, (call) async {
      expect(call.method, 'frame');
      toGame.add(jsonDecode(call.arguments as String));
      return true;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(port, null));
    Future<void> fromGame(Map<String, Object> frame) =>
        messenger.handlePlatformMessage(
          port.name,
          port.codec.encodeMethodCall(MethodCall('frame', jsonEncode(frame))),
          null,
        );
    room.bindNativeGame(5);
    await fromGame({'type': 'room-game-ready', 'serial': 4});
    expect(connection.sent.last['type'], 'set-ready');
    await fromGame({'type': 'room-game-ready', 'serial': 5});
    expect(connection.sent.last, {
      'type': 'prepare-room-handoff',
      'owner': 'game',
      'serial': 5,
    });
    final offer = {
      'type': 'room-handoff-ready',
      'owner': 'game',
      'serial': 5,
      'ticket': 'a' * 43,
    };
    connection.events.add(offer);
    await Future<void>.delayed(Duration.zero);
    expect(toGame.single, offer);
    connection.closeCode = 4008;
    connection.closeReason = 'room handed off';
    await connection.events.close();
    expect(room.connected, isTrue);
    expect(room.chat.phrase('wait', 5), isTrue);
    expect(toGame.single, offer);
    await fromGame({
      'type': 'room-handoff-result',
      'ok': true,
      'owner': 'game',
      'serial': 4,
    });
    expect(toGame.single, offer);
    await fromGame({
      'type': 'room-handoff-result',
      'ok': true,
      'owner': 'game',
      'serial': 5,
    });
    await Future<void>.delayed(Duration.zero);
    expect(toGame, hasLength(2));
    expect(toGame.last, {'type': 'quick-chat', 'phrase': 'wait', 'serial': 5});
    await fromGame({
      'type': 'quick-chat',
      'seat': 1,
      'clientId': 'other-test',
      'room': 'th09mp-0104',
      'phrase': 'nice',
      'serial': 5,
    });
    expect(room.chat.messages.last.phrase, 'nice');
    final recovered = _RoomConnection();
    final reconnected = Completer<void>();
    recovered.events.onListen = reconnected.complete;
    addTearDown(recovered.events.close);
    connection.successor = recovered;
    room.gameReturned(4);
    expect(
      connection.sent.where((row) => row['type'] == 'run-returned'),
      isEmpty,
    );

    // The child process exits before it can offer a handback ticket.
    room.unbindNativeGame(5, returned: true);
    await reconnected.future.timeout(const Duration(seconds: 4));
    recovered.events.add({'type': 'state', 'room': running});
    expect(room.localSeat, 0);
    room.gameReturned(5);
    expect(recovered.sent.where((row) => row['type'] == 'run-returned'), [
      {'type': 'run-returned', 'serial': 5},
    ]);
  });

  test('room snapshot validates capacity and preserves observer data', () {
    final data = {
      'playerCount': 2,
      'difficulty': 99,
      'phase': 'lobby',
      'visibility': 'private',
      'seats': [
        {'clientId': 'fixture-host', 'name': '房主\u202e', 'loadout': 0},
      ],
      'spectators': [
        {'clientId': 'fixture-watcher', 'name': '若鹭姬'},
      ],
    };
    final room = RoomSnapshot.parse(data, _game)!;
    expect(room.options.private, isTrue);
    expect(room.options.difficulty, 4);
    expect(room.seats, hasLength(2));
    expect(room.seats[0]!.name, '房主');
    expect(room.seats[1], isNull);
    expect(room.spectators.single.name, '若鹭姬');
    expect(RoomSnapshot.parse({...data, 'playerCount': 5}, _game), isNull);
    expect(RoomSnapshot.parse({...data, 'phase': 'unknown'}, _game), isNull);
    expect(
      RoomRequest(game: _game, code: '0104').location,
      '/lobby/room/th06/0104',
    );
    expect(RoomRequest.newCode(['1000']), isNot('1000'));
  });

  test(
    'native rooms round-trip against the pinned real Relay',
    () async {
      final relayScript = File('../services/relay/src/netplay-relay.mjs');
      final accountBridge = await HttpServer.bind(
        InternetAddress.loopbackIPv4,
        0,
      );
      addTearDown(() => accountBridge.close(force: true));
      final history = <Map<String, Object?>>[];
      final reports = <Map<String, Object?>>[];
      accountBridge.listen((request) async {
        final response = request.response;
        response.headers.contentType = ContentType.json;
        Object body;
        switch (request.uri.pathSegments.last) {
          case 'events':
            await Future<void>.delayed(const Duration(milliseconds: 150));
            body = [];
          case 'history':
            body = {'throughId': history.length, 'entries': history};
          case 'status':
            body = {'bannedUntil': 0};
          case 'messages':
            final value = await _readJson(request);
            body = {
              ...value,
              'type': 'free-chat',
              'messageId': history.length + 1,
              'name': '灵梦',
              'authorId': value['userId'],
            };
            history.add(body as Map<String, Object?>);
          case 'reports':
            reports.add(await _readJson(request));
            body = {'ok': true};
          default:
            response.statusCode = HttpStatus.notFound;
            body = {'code': 'not-found'};
        }
        response.write(jsonEncode(body));
        await response.close();
      });
      final node = await Process.start(
        'node',
        [relayScript.absolute.path],
        environment: {
          for (final name in ['PATH', 'SystemRoot', 'TEMP', 'TMP'])
            if (Platform.environment[name] case final String value) name: value,
          'EAGLER_NETPLAY_RELAY_HOST': '127.0.0.1',
          'EAGLER_NETPLAY_RELAY_PORT': '0',
          'EAGLER_NETPLAY_STUN_URLS': '',
          'ACCOUNT_RELAY_SECRET': _ticketKey,
          'ACCOUNT_API_INTERNAL_URL': 'http://127.0.0.1:${accountBridge.port}',
        },
        includeParentEnvironment: false,
      );
      final port = Completer<int>();
      final stdout = node.stdout
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen((line) {
            final match = RegExp(r'listening ws://127\.0\.0\.1:(\d+)')
                .firstMatch(line);
            if (match != null && !port.isCompleted) {
              port.complete(int.parse(match.group(1)!));
            }
          });
      final log = StringBuffer();
      final stderr = node.stderr.transform(utf8.decoder).listen(log.write);
      final published =
          (jsonDecode(File('assets/game_catalog.json').readAsStringSync())
                  as List)
              .cast<Map<String, dynamic>>()
              .map(Game.fromJson)
              .where(
                (game) =>
                    const ['th05', 'th08', 'th09', 'th10', 'th11', 'th12', 'th15', 'th17']
                        .contains(game.id),
              );
      final relayGames = [_game, _other, ...published];
      HttpServer? manifest;
      LobbyDirectory? directory;
      LobbyDirectory? recoveredDirectory;
      final sessions = <RoomSession>[];

      try {
        final relayPort = await port.future.timeout(
          const Duration(seconds: 8),
          onTimeout: () => throw StateError('Relay startup failed: $log'),
        );
        final endpoint = Uri(scheme: 'ws', host: '127.0.0.1', port: relayPort);
        manifest = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        final origin = Uri.http('127.0.0.1:${manifest.port}');
        manifest.listen((request) async {
          request.response.headers.contentType = ContentType.json;
          request.response.write(
            jsonEncode({
              'schema': 'eagler-touhou/site-manifest/1',
              'shared': {'netplayRelay': endpoint.toString()},
              'games': {
                for (final game in relayGames)
                  game.id: {'multiplayerRuntime': 'runtime.json'},
              },
            }),
          );
          await request.response.close();
        });
        SharedPreferencesAsyncPlatform.instance =
            InMemorySharedPreferencesAsync.empty();
        final live = LobbyDirectory(
          relayGames,
          origin: origin,
          preferences: KeyValueStore(),
        );
        directory = live;
        live.start();
        await _until(live, () => live.roomRelay != null, '大厅目录');
        final access = live.roomRelay!;
        const code = '4157';
        final voice = <RoomSession, List<String>>{};
        RoomSession connect(
          RoomRequest request, {
          bool host = false,
          RoomRepository? repository,
          RoomInputLoader? readInput,
          Future<NativeRoomBuild?> Function(Game)? readRoomBuild,
        }) {
          final spoken = <String>[];
          final client = RoomSession(
            repository: repository,
            relay: host
                ? access
                : (
                    endpoint: access.endpoint,
                    origin: origin,
                    member: const Uuid().v4(),
                    products: access.products,
                  ),
            request: request,
            readRoomBuild: readRoomBuild,
            readInput:
                readInput ??
                (_, {required restrictMovement}) async =>
                    (movementMode: 'joystick', touchEnabled: false),
            onPhrase: spoken.add,
            identityTicket: host
                ? (challenge) async => _ticket(challenge)
                : null,
          );
          sessions.add(client);
          voice[client] = spoken;
          client.start();
          return client;
        }

        final host = connect(
          const RoomRequest(
            game: _game,
            code: code,
            create: (
              players: 2,
              difficulty: 1,
              private: false,
              limitMovement: true,
              unrated: false,
            ),
          ),
          host: true,
        );
        await _until(host, () => host.ownsRoom, '创建房间并入座 P1');
        await _until(
          live,
          () => live.rooms.any((room) => room.code == code),
          '大厅公开房间',
        );
        expect(host.snapshot!.options.limitMovement, isTrue);

        var guestMovement = 'touch-unlimited';
        var movementDecisions = 0;
        final guest = connect(
          const RoomRequest(game: _other, code: code),
          readInput: (_, {required restrictMovement}) async {
            if (restrictMovement && guestMovement == 'touch-unlimited') {
              movementDecisions++;
              return null;
            }
            return (movementMode: guestMovement, touchEnabled: true);
          },
        );
        await _until(guest, () => guest.connected, '房号按作品重定向');
        expect(guest.game.id, _game.id);
        expect(guest.localSeat, isNull);
        await guest.takeSeat(1);
        expect(movementDecisions, 1);
        expect(guest.localSeat, isNull);
        expect(host.snapshot!.seats[1], isNull);
        guestMovement = 'touch';
        await guest.takeSeat(1);
        await _until(guest, () => guest.localSeat == 1, '加入 P2');
        await _until(host, () => host.snapshot!.seats[1] != null, 'P1 看到 P2');
        expect(host.snapshot!.seats[1]!.movement, RoomMovement.touch);
        guestMovement = 'joystick';
        await guest.refreshMovement();
        await _until(
          host,
          () => host.snapshot!.seats[1]!.movement == RoomMovement.normal,
          'P1 收到 P2 更新的移动方式',
        );

        final viewer = connect(
          const RoomRequest(game: _game, code: code, watch: true),
        );
        await _until(viewer, () => viewer.watching, '新会话进旁观席');
        await _until(
          host,
          () => host.snapshot!.spectators.length == 1,
          '房主看到旁观者',
        );
        expect(viewer.localSeat, isNull);
        expect(guest.chat.phrase('wait', guest.snapshot!.serial), isTrue);
        expect(guest.chat.phrase('thanks', guest.snapshot!.serial), isFalse);
        await _until(host.chat, () => host.chat.messages.isNotEmpty, '玩家快捷发言');
        expect(host.chat.messages.single.phrase, 'wait');
        expect(viewer.chat.phrase('thanks', viewer.snapshot!.serial), isTrue);
        await _until(
          guest.chat,
          () => guest.chat.messages.length == 2,
          '旁观者快捷发言',
        );
        expect(guest.chat.messages.last.phrase, 'thanks');
        expect(guest.chat.messages.last.spectator, isTrue);
        expect(voice[guest], ['wait']);
        expect(voice[host], ['wait']);
        await _until(
          viewer.chat,
          () => viewer.chat.messages.length == 2,
          '旁观者收到双方发言',
        );
        expect(voice[viewer], unorderedEquals(['wait', 'thanks']));
        expect(guest.chat.sendText('游客文字', guest.snapshot!.serial), isFalse);
        await _until(host.chat, () => host.chat.registered, '账号签发和发言资格');
        expect(host.chat.sendText('等待下一位玩家', host.snapshot!.serial), isTrue);
        await _until(host.chat, () => !host.chat.busy, '发言回执');
        await _until(
          guest.chat,
          () => guest.chat.messages.lastOrNull?.id == 1,
          '游客接收文字',
        );
        expect(guest.chat.messages.last.text, '等待下一位玩家');
        expect(history.single['userId'], 'fixture-user');
        expect(history.single['sessionId'], 'fixture-session');
        expect(guest.chat.report(guest.chat.messages.last, '隔离测试'), isTrue);
        await _until(guest.chat, () => !guest.chat.busy, '举报回执');
        expect(guest.chat.result, RoomChatResult.reportSent);
        expect(reports.single['messageId'], 1);
        expect(reports.single['reason'], '隔离测试');
        final second = host.snapshot!.seats[1]!;
        host.manageSeat(1, second.id, remove: false);
        await _until(
          guest,
          () => guest.watching && guest.localSeat == null,
          '移到旁观席',
        );

        host.changeOptions(
          (
            players: 3,
            difficulty: 2,
            private: true,
            limitMovement: true,
            unrated: false,
          ),
          rules: {
            RoomRule.challengeMode: true,
            RoomRule.challengeKeepBullets: true,
          },
        );
        await _until(
          viewer,
          () => viewer.snapshot?.options.players == 3,
          '房主选项同步',
        );
        expect(viewer.snapshot!.options.difficulty, 2);
        expect(viewer.snapshot!.rules[RoomRule.challengeMode], isTrue);
        expect(viewer.snapshot!.rules[RoomRule.challengeKeepBullets], isTrue);
        await _until(
          live,
          () => !live.rooms.any((room) => room.code == code),
          '私人房间退出公开目录',
        );
        final removed = host.snapshot!.spectators.firstWhere(
          (entry) => entry.id == second.id,
        );
        host.removeSpectator(removed.id);
        await _until(
          guest,
          () => guest.connection == RoomConnection.closed,
          '房主移出旁观者',
        );
        expect(guest.notice, RoomProblem.removed);

        await viewer.leave();
        await _until(host, () => host.snapshot!.spectators.isEmpty, '旁观者主动离房');
        host.changeOptions((
          players: 2,
          difficulty: 1,
          private: false,
          limitMovement: true,
          unrated: false,
        ));
        await _until(
          live,
          () => live.rooms.any((room) => room.code == code),
          '房间重新公开',
        );
        final successor = connect(RoomRequest(game: _game, code: code));
        await _until(successor, () => successor.connected, '接任者进入房间');
        successor.takeSeat(1);
        await _until(successor, () => successor.localSeat == 1, '接任者入座 P2');
        successor.changeOptions(
          successor.snapshot!.options,
          rules: {RoomRule.challengeMode: false},
        );
        expect(successor.ownsRoom, isFalse);
        await host.leave();
        await _until(
          successor,
          () => successor.snapshot!.seats.first == null,
          '原房主离开后 P1 空出',
        );
        expect(successor.localSeat, 1);
        expect(successor.snapshot!.rules[RoomRule.challengeMode], isTrue);
        successor.takeSeat(0);
        await _until(successor, () => successor.ownsRoom, '主动接任 P1');
        expect(successor.snapshot!.seats[1], isNull);
        successor.changeOptions(
          successor.snapshot!.options,
          rules: {RoomRule.challengeMode: false},
        );
        await _until(
          successor,
          () => successor.snapshot!.rules[RoomRule.challengeMode] == false,
          '新房主关闭挑战模式',
        );
        expect(
          successor.snapshot!.rules[RoomRule.challengeKeepBullets],
          isFalse,
        );
        await successor.leave();
        await _until(
          live,
          () => !live.rooms.any((room) => room.code == code),
          '房主主动离房并释放席位',
        );
        for (final (title, rules) in [
          ('th05', {RoomRule.initialSpares: 4, RoomRule.initialBombs: 1}),
          ('th09', {RoomRule.disableLocalChargePriority: false}),
          ('th10', {RoomRule.challengeMode: true}),
          ('th15', {RoomRule.chapterThreshold: 2500000}),
        ]) {
          final game = relayGames.singleWhere((game) => game.id == title);
          final session = connect(
            RoomRequest(
              game: game,
              code: '50${game.number}',
              create: (
                players: 2,
                difficulty: 1,
                private: true,
                limitMovement: true,
                unrated: false,
              ),
            ),
          );
          await _until(session, () => session.ownsRoom, '创建 $title 私人房间');
          final options = session.snapshot!.options;
          expect(
            rules.entries.any(
              (entry) => session.snapshot!.rules[entry.key] != entry.value,
            ),
            isTrue,
            reason: '$title defaults ${session.snapshot!.rules}',
          );
          session.changeOptions(options, rules: rules);
          await _until(
            session,
            () => rules.entries.every(
              (entry) => session.snapshot!.rules[entry.key] == entry.value,
            ),
            '$title 作品规则写入并回读',
          );
          if (title == 'th05') {
            final guest = connect(RoomRequest(game: game, code: session.code));
            await _until(guest, () => guest.connected, '访客进入选机大厅');
            expect(guest.setLoadout(1), isTrue);
            await guest.takeSeat(1);
            await _until(
              session,
              () => session.snapshot!.seats[1]?.loadout == 1,
              '访客带选机入座',
            );
            await _until(guest, () => guest.localSeat == 1, '访客就座');
            final build = (generation: '1' * 64, webRtc: true);
            await session.prepareNativeGame(build);
            await guest.prepareNativeGame(build);
            await _until(session, () => session.canStart, '双方准备');
            final previous = session.snapshot!.settingsVersion!;
            expect(guest.setLoadout(3), isTrue);
            await _until(
              session,
              () => session.snapshot!.seats[1]?.loadout == 3,
              '房主看见访客更换自机',
            );
            expect(session.snapshot!.seats.first!.loadout, 0);
            expect(
              session.snapshot!.seats.every((seat) => !seat!.ready),
              isTrue,
            );
            expect(session.snapshot!.settingsVersion, greaterThan(previous));
            expect(session.canStart, isFalse);
            await _until(guest, () => !guest.loadoutPending, '访客选机已确认');
            guest.spectate();
            await _until(guest, () => guest.watching, '访客转为观众');
            expect(guest.setLoadout(0), isFalse);
            await guest.leave();
          }
          if (title == 'th09' || title == 'th10') {
            final interrupted = _DropStart();
            final opponent = connect(
              RoomRequest(game: game, code: session.code, autoSeat: true),
              repository: interrupted,
            );
            await _until(opponent, () => opponent.localSeat == 1, '$title 客人入座');
            await _until(session, () => session.snapshot!.seats[1] != null,
                '$title 房主收到客人入座');
            await _playTwoRuns(session, opponent, origin.origin);
            expect(interrupted.dropped, isTrue);
            await opponent.leave();
          }
          await session.leave();
        }
        for (final id in ['th11', 'th12', 'th15', 'th17']) {
          final game = relayGames.singleWhere((game) => game.id == id);
          final prepared = (generation: 'ab' * 32, webRtc: true);
          final replacement = (generation: 'cd' * 32, webRtc: true);
          var local = prepared;
          var verifications = 0;
          final owner = connect(
            RoomRequest(
              game: game,
              code: '61${game.number}',
              create: (
                players: 2,
                difficulty: 1,
                private: true,
                limitMovement: false,
                unrated: false,
              ),
            ),
            readRoomBuild: (_) async => prepared,
          );
          await _until(owner, () => owner.ownsRoom, '$id 房主入座');
          final peer = connect(
            RoomRequest(game: game, code: owner.code, autoSeat: true),
            readRoomBuild: (_) async {
              verifications++;
              return local;
            },
          );
          await _until(peer, () => peer.localSeat == 1, '$id 客人入座');
          await _until(owner, () => owner.snapshot!.seats[1] != null,
              '$id 房主收到客人入座');
          for (final replaced in [true, false]) {
            if (!replaced) {
              const manual = (rollback: false, frames: 4);
              owner.changeTiming(manual);
              for (final player in [owner, peer]) {
                await _until(
                  player,
                  () => player.snapshot!.timing == manual,
                  '$id 双方确认四帧输入延迟',
                );
              }
            }
            local = prepared;
            await owner.prepareNativeGame(prepared);
            await peer.prepareNativeGame(prepared);
            await _until(owner, () => owner.canStart, '$id 两席已准备');
            if (replaced) local = replacement;
            expect(owner.actOnPreparedSeat(), isTrue);
            for (final player in [owner, peer]) {
              if (replaced) {
                await _until(
                  player,
                  () => player.snapshot!.seats.every(
                    (seat) => seat?.ready == false,
                  ),
                  '$id 确认后换版要求双方重新准备',
                );
                expect(player.snapshot!.waiting, isTrue);
                expect(player.snapshot!.serial, 0);
              } else {
                await _until(
                  player,
                  () => player.nativeGameStart(prepared.generation) != null,
                  '$id 重新核实原程序后第一局开始',
                );
                expect(player.snapshot!.serial, 1);
                final start = player.nativeGameStart(prepared.generation)!;
                expect(start['room'], containsPair('inputDelay', 4));
                expect(start['room'], containsPair('adonisMode', 1));
              }
              expect(player.nativeGameStart(replacement.generation), isNull);
            }
            expect(verifications, replaced ? 1 : 2);
          }
          // A verified program can still disappear before its first
          // gameplay connection. One failure must release both players.
          peer.gameReturned(1, launchFailed: true);
          for (final player in [owner, peer]) {
            await _until(
              player,
              () => player.snapshot!.waiting &&
                  player.snapshot!.seats.every((seat) => seat?.ready == false),
              '$id 客人启动失败后双方回房重新准备',
            );
            expect(player.localSeat, player == owner ? 0 : 1);
            expect(player.nativeGameStart(prepared.generation), isNull);
          }
          await owner.prepareNativeGame(prepared);
          await peer.prepareNativeGame(prepared);
          await _until(owner, () => owner.canStart, '$id 原席重新准备');
          expect(owner.actOnPreparedSeat(), isTrue);
          for (final player in [owner, peer]) {
            await _until(
              player,
              () => player.nativeGameStart(prepared.generation) != null,
              '$id 第二局再次核实原程序',
            );
            expect(player.snapshot!.serial, 2);
          }
          expect(verifications, 3);
          peer.gameReturned(1, launchFailed: true);
          expect(peer.nativeGameStart(prepared.generation), isNotNull);
          await peer.leave();
          await owner.leave();
        }
        final timedGame = relayGames.singleWhere((game) => game.id == 'th08');
        final ownerSocket = _DelayedReplies();
        final timeOwner = connect(
          RoomRequest(
            game: timedGame,
            code: '5080',
            create: (
              players: 2,
              difficulty: 1,
              private: true,
              limitMovement: true,
              unrated: false,
            ),
          ),
          repository: ownerSocket,
        );
        await _until(timeOwner, () => timeOwner.ownsRoom, 'th08 房主入座');
        final oldGame = relayGames.singleWhere((game) => game.id == 'th10');
        RoomRequest invite({bool watch = false}) {
          final url = RoomRequest(game: oldGame, code: '5080', watch: watch)
              .inviteLink(origin, 'zh-CN');
          return RoomRequest.fromInviteLink(url.toString(), origin, relayGames)!;
        }
        final timeViewer = connect(invite(watch: true));
        await _until(timeViewer, () => timeViewer.watching, '旧邀请进入 th08 旁观席');
        await _until(timeOwner, () => timeOwner.snapshot!.spectators.length == 1,
            '房主收到旁观加入');
        expect(timeOwner.snapshot!.seats[1], isNull);
        expect(timeViewer.game.id, timedGame.id);
        const defaultInput = (movementMode: 'joystick', touchEnabled: false);
        Completer<RoomInput?>? inputCheck;
        final replies = _DelayedReplies();
        final timeGuest = connect(
          invite(),
          repository: replies,
          readInput: (_, {required restrictMovement}) =>
              inputCheck?.future ?? Future.value(defaultInput),
        );
        await _until(timeGuest, () => timeGuest.localSeat == 1, '旧邀请自动入座 th08');
        expect(timeGuest.game.id, timedGame.id);
        expect(timeGuest.snapshot!.options.private, isTrue);
        final fullRoomGuest = connect(invite());
        await _until(fullRoomGuest, () => fullRoomGuest.watching, '满房邀请转旁观');
        expect(fullRoomGuest.localSeat, isNull);
        await fullRoomGuest.leave();

        // As on the web, the host can change titles in the same room.
        // Players and observers follow the same room in both directions.
        final seatId = timeGuest.snapshot!.seats[1]!.id;
        for (final target in [oldGame, timedGame]) {
          ownerSocket.channel.send({
            'type': 'switch-product',
            'product': target.multiplayerProduct,
          });
          for (final member in [timeOwner, timeGuest, timeViewer]) {
            await _until(
              member,
              () => member.game.id == target.id && member.connected,
              '原房转入 ${target.id}',
            );
            expect(member.snapshot!.seats[1]?.id, seatId);
          }
          expect(timeOwner.ownsRoom, isTrue);
          expect(timeGuest.localSeat, 1);
          expect(timeViewer.watching, isTrue);
        }
        await timeViewer.leave();
        await _until(timeGuest, () => timeGuest.connected, 'th08 客户端加入');
        expect(timeGuest.snapshot!.timing, (rollback: true, frames: null));
        timeOwner.changeTiming((rollback: false, frames: 9));
        await _until(
          timeGuest,
          () => timeGuest.snapshot?.timing == (rollback: false, frames: 9),
          '访客回读 th08 的 9 帧输入延迟',
        );
        await _until(
          timeOwner,
          () => timeOwner.snapshot?.timing == (rollback: false, frames: 9),
          '房主收到时序回执',
        );
        timeGuest.changeTiming((rollback: true, frames: null));
        timeOwner.changeTiming((rollback: false, frames: 10));
        timeOwner.changeTiming((rollback: false, frames: null));
        await _until(
          timeGuest,
          () => timeGuest.snapshot?.timing == (rollback: false, frames: null),
          '访客回读 th08 的自动实测设置',
        );
        expect(timeGuest.notice, isNull);
        expect(timeOwner.notice, isNull);

        // Both clicks precede the asynchronous input check. Only the most
        // recent open seat should reach the room.
        final guestId = timeGuest.snapshot!.seats[1]!.id;
        timeOwner.changeOptions((
          players: 3,
          difficulty: 1,
          private: true,
          limitMovement: true,
          unrated: false,
        ));
        await _until(timeGuest, () => timeGuest.snapshot?.seats.length == 3, '三人房');
        timeGuest.standUp();
        await _until(timeGuest, () => timeGuest.localSeat == null, '让出二号席');
        await Future.wait([timeGuest.takeSeat(1), timeGuest.takeSeat(2)]);
        await _until(timeGuest, () => timeGuest.localSeat == 2, '按最后一次点击入座');
        await _until(
          timeOwner,
          () => timeOwner.snapshot?.seats[2]?.id == guestId,
          '房主看到同一玩家在三号席',
        );
        expect(timeOwner.snapshot!.seats[1], isNull);

        // Let both earlier moves reach Relay while the last choice is still
        // checking input. The intermediate P2 must not swallow the final P2.
        timeGuest.standUp();
        await _until(timeGuest, () => timeGuest.localSeat == null, '让出三号席');
        final release = Completer<void>();
        replies.gate = release.future;
        late final Future<void> lastChoice;
        try {
          for (final seat in [1, 2]) {
            await timeGuest.takeSeat(seat);
            await _until(
              timeOwner,
              () => timeOwner.snapshot?.seats[seat]?.id == guestId,
              '房主确认第 ${seat + 1} 席',
            );
          }
          inputCheck = Completer<RoomInput?>();
          lastChoice = timeGuest.takeSeat(1);
        } finally {
          replies.gate = null;
          release.complete();
        }
        await _until(timeGuest, () => timeGuest.localSeat == 2, '确认中间的三号席');
        inputCheck.complete(defaultInput);
        await lastChoice;
        await _until(timeGuest, () => timeGuest.localSeat == 1, '最后改回二号席');
        await _until(
          timeOwner,
          () => timeOwner.snapshot?.seats[1]?.id == guestId,
          '房主看到访客最终坐到二号席',
        );
        expect(timeOwner.snapshot!.seats[2], isNull);

        await _until(live, () => live.occupiedRoomCode == null, '前一房间已清理');
        final leftOpen = connect(
          const RoomRequest(
            game: _game,
            code: '4162',
            create: (
              players: 2,
              difficulty: 1,
              private: true,
              limitMovement: false,
              unrated: false,
            ),
          ),
          host: true,
        );
        await _until(leftOpen, () => leftOpen.ownsRoom, '创建待恢复的私人房间');
        final recovered = recoveredDirectory = LobbyDirectory(
          relayGames,
          origin: origin,
          preferences: KeyValueStore(),
        );
        recovered.start();
        await _until(
          recovered,
          () => recovered.occupiedRoomCode == '4162',
          '新大厅读取原房间',
        );
        expect(recovered.rooms.any((room) => room.code == '4162'), isFalse);
        expect(recovered.canReleaseMembership, isTrue);
        expect(
          await recovered.releaseMembership(),
          LobbyReleaseResult.released,
        );
        expect(recovered.occupiedRoomCode, isNull);
        await _until(
          leftOpen,
          () => leftOpen.connection == RoomConnection.closed,
          '原房间连接已断开',
        );
        expect(timeGuest.connected, isTrue);
      } finally {
        for (final session in sessions.reversed) {
          await session.leave();
          session.dispose();
        }
        directory?.dispose();
        recoveredDirectory?.dispose();
        await manifest?.close(force: true);
        node.kill();
        await node.exitCode.timeout(const Duration(seconds: 5));
        await stdout.cancel();
        await stderr.cancel();
      }
    },
    timeout: const Timeout(Duration(minutes: 1)),
    skip: Platform.environment['TOUHOU_VERIFY_RELAY_ROOMS'] != '1',
  );
}
