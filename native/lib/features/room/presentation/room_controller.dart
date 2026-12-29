import 'dart:async';

import 'package:touhouonline/core/platform/native_room_port.dart';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/room/presentation/room_chat.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/room/domain/room_repository.dart';
import 'package:touhouonline/features/room/presentation/room_labels.dart';
import 'package:touhouonline/features/room/presentation/room_state.dart';

part 'room_commands.dart';
part 'room_handoff.dart';
part 'room_messages.dart';

/// Owns admission, reconnect, seat and spectator logic of one room session.
/// Sockets and JSON framing stay behind [RoomRepository].
class RoomController extends ChangeNotifier {
  RoomController({
    required this._relay,
    required RoomRequest request,
    required this.repository,
    this.identityTicket,
    this.readRoomBuild,
    this.onPhrase,
    this.onMovementRestricted,
    required this.readInput,
    String? clientId,
  }) : _request = request,
       _clientId = clientId ?? const Uuid().v4(),
       game = request.game,
       _wantWatch = request.watch;

  final RoomRepository repository;
  final RoomRelay _relay;
  final RoomRequest _request;
  final Future<String?> Function(String challenge)? identityTicket;
  final void Function(String)? onPhrase;
  final VoidCallback? onMovementRestricted;
  final RoomInputLoader readInput;
  final Future<NativeRoomBuild?> Function(Game)? readRoomBuild;
  final String _clientId;
  final _visitedProducts = <String>{};
  RoomChannel? _channel;
  StreamSubscription<dynamic>? _events;
  Timer? _deadline;
  Timer? _retry;
  RoomPhase _phase = const RoomConnecting();
  // The Relay has admitted this client to the room (a state frame or a
  // room-product redirect arrived); creation options are only sent before.
  bool _admitted = false;
  String? _roomInstance;
  // A connection attempt is in flight.
  bool _connecting = false;
  bool _wantWatch;
  bool _watchCancelled = false;
  bool _closed = false;
  bool _disposed = false;
  int _attempt = 0;
  int _epoch = 0;
  int? _seatOnAdmission;
  int? _pendingSeat;
  int _seatRevision = 0;
  int? _unrestrictedSeatAttempt;
  int _movementRevision = 0;
  Map<String, dynamic>? _gameStart;
  bool _startRequested = false;
  bool _nativePairOnly = false;
  bool _cancelInFlight = false;
  bool _supportsRunReturn = false;
  bool _supportsProgramCheck = false;
  String? _preparedGeneration;
  String? _programCheckId;
  int? _returnedSerial;
  bool _launchFailed = false;
  RoomChannel? _reportedReturnChannel;
  final _gamePort = NativeRoomPort();
  int? _gameSerial;
  bool _supportsHandoff = false;
  int? _gameSeat;
  bool _gameReady = false;
  bool _takingGameRoom = false;
  bool _gameOwnsRoom = false;
  bool _identityRefreshPending = false;
  Map<String, Object>? _handoffChat;
  Timer? _handoffDeadline;

  late final chat = RoomChat(
    (message) => (localSeat != null || watching) && _send(message),
    onPhrase: onPhrase,
  );
  Game game;

  RoomPhase get phase => _phase;
  RoomSnapshot? get snapshot => _phase.snapshot;
  RoomConnection get connection => _phase.connection;
  RoomProblem? get notice => _phase.notice;
  bool get watchReady => _phase.watchReady;

  RoomRole get role => switch (_phase) {
    RoomLive(:final role) => role,
    _ => RoomRole.of(snapshot, _clientId),
  };

  String? statusText(LauncherStrings strings, String language) =>
      notice == RoomProblem.rejected &&
          language == 'zh-CN' &&
          _phase.serverDetail != null
      ? _phase.serverDetail
      : notice?.label(strings);

  String get code => _request.code;
  String get _roomId => '${game.multiplayerProduct}-$code';
  bool get connected => _phase is RoomLive;
  int? get localSeat => switch (role) {
    RoomSeated(:final seat) => seat,
    _ => null,
  };

  bool get watching => role is RoomSpectating;

  bool get ownsRoom => connected && localSeat == 0;
  bool get restrictsMovement => snapshot?.options.limitMovement == true;
  bool get restrictsLocalMovement => restrictsMovement && localSeat != null;

  void start() {
    if (_epoch > 0 || _closed) return;
    _visitedProducts.add(game.multiplayerProduct);
    _seatOnAdmission = _request.create == null ? null : 0;
    unawaited(_connect());
  }

  void reconnect() {
    if (_closed || connected || _connecting) return;
    _retry?.cancel();
    _attempt = 0;
    unawaited(_connect());
  }

  void refreshIdentity() {
    if (_closed || !connected) return;
    // A normal join would retire the pending handoff or compete with the
    // game's live socket. Refresh once the launcher has the room back.
    if (_gameSerial != null) {
      _identityRefreshPending = true;
      return;
    }
    unawaited(_connect());
  }

  void gameReturned(int serial, {bool launchFailed = false}) {
    if (_closed ||
        _phase is RoomClosed ||
        snapshot?.serial != serial ||
        snapshot?.waiting != false ||
        localSeat == null) {
      return;
    }
    _returnedSerial = serial;
    _launchFailed = launchFailed && snapshot?.phase == 'starting';
    _reportGameReturn();
    reconnect();
  }

  void bindNativeGame(int serial) {
    _gameSerial = serial;
    _gameSeat = localSeat;
    _gamePort.observe(_receiveGameFrame);
  }

  void unbindNativeGame(int serial, {required bool returned}) {
    if (_gameSerial != serial) return;
    _gameSerial = null;
    _gameReady = false;
    _takingGameRoom = false;
    _gameOwnsRoom = false;
    _handoffChat = null;
    _handoffDeadline?.cancel();
    _gamePort.observe(null);
    final refresh = _identityRefreshPending;
    _identityRefreshPending = false;
    if (returned) gameReturned(serial);
    if (!_closed && _channel == null && connected) {
      // The ordinary reconnect already requests a fresh identity.
      _interrupted(_epoch, RoomProblem.disconnected);
    } else if (refresh) {
      refreshIdentity();
    }
  }

  void _reportGameReturn() {
    final serial = _returnedSerial;
    final channel = _channel;
    if (!_supportsRunReturn ||
        serial == null ||
        channel == _reportedReturnChannel ||
        snapshot?.serial != serial ||
        snapshot?.waiting != false ||
        localSeat == null) {
      return;
    }
    if (_send({
      'type': 'run-returned',
      'serial': serial,
      if (_launchFailed && _supportsProgramCheck) 'launchFailed': true,
    })) {
      _reportedReturnChannel = channel;
    }
  }

  RoomParticipant? participant(String client) {
    final state = snapshot;
    if (state == null) return null;
    for (final entry in [...state.seats, ...state.spectators]) {
      if (entry?.id == client) return entry;
    }
    return null;
  }

  Uri _address() {
    final options = !_admitted ? _request.create : null;
    final query = {..._relay.endpoint.queryParameters}
      ..removeWhere(
        (key, _) => const [
          'room',
          'roomInstance',
          'lobby',
          'member',
          'intent',
          'directory',
          'diagnostic',
          'run',
          'player',
          'signal',
          'spectator',
          'players',
          'difficulty',
        ].contains(key),
      );
    return _relay.endpoint.removeFragment().replace(
      queryParameters: {
        ...query,
        'room': _roomId,
        'roomInstance': ?_roomInstance,
        'lobby': _clientId,
        'member': _relay.member,
        'intent': options == null ? 'join' : 'create',
        if (options != null) ...{
          'players': options.players.toString(),
          'difficulty': options.difficulty.toString(),
          'visibility': options.private ? 'private' : 'public',
          'disableCheatMovement': options.limitMovement ? '1' : '0',
          if (game.id == 'th09') ...{
            'disableLocalChargePriority': '1',
            'unrated': options.unrated ? '1' : '0',
          },
        },
      },
    );
  }

  Future<void> _connect() async {
    if (_closed) return;
    final epoch = ++_epoch;
    _supportsProgramCheck = false;
    _programCheckId = null;
    _unrestrictedSeatAttempt = null;
    _connecting = true;
    _deadline?.cancel();
    await _retireSocket();
    if (!_current(epoch)) return;
    chat.connectionLost();
    final last = _phase.snapshot;
    _phase = last == null
        ? RoomConnecting(redirected: _admitted)
        : RoomReconnecting(
            snapshot: last,
            problem: null,
            watchReady: _phase.watchReady,
          );
    notifyListeners();
    try {
      final channel = await repository.connect(
        _address(),
        origin: _relay.origin.origin,
      );
      if (!_current(epoch)) {
        await channel.close(leave: true);
        return;
      }
      _channel = channel;
      _deadline = Timer(
        const Duration(seconds: 10),
        () => _interrupted(epoch, RoomProblem.timeout),
      );
      _events = channel.frames.listen(
        (frame) {
          if (_channel == channel) _receive(epoch, frame);
        },
        onError: (Object _) => _socketEnded(epoch, channel),
        onDone: () => _socketEnded(epoch, channel),
        cancelOnError: true,
      );
    } on TimeoutException {
      _interrupted(epoch, RoomProblem.timeout);
    } on Object {
      _interrupted(epoch, RoomProblem.disconnected);
    }
  }

  // Each handback installs a new lobby socket. Its next transfer closes
  // exactly like the initial socket, possibly before the game forwards its ACK.
  void _socketEnded(int epoch, RoomChannel channel) {
    if (!_current(epoch) || _channel != channel) return;
    if (channel.closeCode == 4008 && channel.closeReason == 'room handed off') {
      _channel = null;
      if (!_takingGameRoom && !_gameOwnsRoom) {
        _interrupted(epoch, RoomProblem.disconnected);
      }
      return;
    }
    _interrupted(
      epoch,
      RoomProblem.disconnected,
      terminal: RoomProblem.terminal(channel.closeCode, channel.closeReason),
    );
  }

  bool _current(int epoch) => !_closed && epoch == _epoch;

  void _setNotice(RoomProblem? problem, {bool keepDetail = true}) {
    _phase = _phase.withNotice(
      problem,
      serverDetail: keepDetail ? _phase.serverDetail : null,
    );
  }

  void _roomChanged() => notifyListeners();

  void _interrupted(int epoch, RoomProblem problem, {RoomProblem? terminal}) {
    if (!_current(epoch)) return;
    _handoffDeadline?.cancel();
    _takingGameRoom = false;
    _handoffChat = null;
    ++_epoch;
    _connecting = false;
    _deadline?.cancel();
    _retry?.cancel();
    unawaited(_retireSocket());
    final previous = _phase;
    _phase = terminal == null
        ? RoomReconnecting(
            snapshot: previous.snapshot,
            problem: previous.notice ?? problem,
            serverDetail: previous.serverDetail,
            watchReady: previous.watchReady,
          )
        : RoomClosed(
            problem: terminal,
            lastSnapshot: previous.snapshot,
            watchReady: previous.watchReady,
          );
    chat.connectionLost();
    notifyListeners();
    if (terminal == null) {
      _retry = Timer(Duration(seconds: 1 << _attempt.clamp(0, 3)), () {
        if (!_closed) unawaited(_connect());
      });
      _attempt++;
    }
  }

  Future<void> _retireSocket({bool leave = false}) async {
    final channel = _channel;
    _channel = null;
    final events = _events;
    _events = null;
    try {
      await channel?.close(leave: leave).timeout(const Duration(seconds: 2));
    } on Exception {
      // Socket closure is also observed by Relay's disconnect timer.
    } finally {
      await events?.cancel();
    }
  }

  Future<void> leave() async {
    if (_closed) return;
    _closed = true;
    ++_epoch;
    _deadline?.cancel();
    _retry?.cancel();
    if (_gameSerial case final int serial) {
      unbindNativeGame(serial, returned: false);
    }
    await _retireSocket(leave: true);
    repository.close();
  }

  @override
  void dispose() {
    if (_disposed) return;
    _disposed = true;
    unawaited(leave());
    chat.dispose();
    super.dispose();
  }
}
