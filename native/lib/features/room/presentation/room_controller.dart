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

/// Owns admission, reconnect, seat and spectator logic of one room session.
/// Sockets and JSON framing stay behind [RoomRepository].
class RoomController extends ChangeNotifier {
  RoomController({
    required this._relay,
    required RoomRequest request,
    required this.repository,
    this.identityTicket,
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
  // A connection attempt is in flight.
  bool _connecting = false;
  bool _wantWatch;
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
  int? _returnedSerial;
  RoomChannel? _reportedReturnChannel;
  final _gamePort = NativeRoomPort();
  int? _gameSerial;
  bool _supportsHandoff = false;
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

  void gameReturned(int serial) {
    if (_closed ||
        _phase is RoomClosed ||
        snapshot?.serial != serial ||
        snapshot?.waiting != false ||
        localSeat == null) {
      return;
    }
    _returnedSerial = serial;
    _reportGameReturn();
    reconnect();
  }

  void bindNativeGame(int serial) {
    _gameSerial = serial;
    _gamePort.observe(_receiveGameFrame);
  }

  void unbindNativeGame(int serial, {required bool returned}) {
    if (_gameSerial != serial) return;
    _gameSerial = null;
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
    if (_send({'type': 'run-returned', 'serial': serial})) {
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

  void _receive(int epoch, Map<String, dynamic> raw) {
    if (!_current(epoch)) return;

    switch (raw['type']) {
      case 'room-handoff-ready':
        if (raw['ticket'] case final String ticket
            when _takingGameRoom &&
                raw['owner'] == 'game' &&
                raw['serial'] == _gameSerial) {
          unawaited(
            _gamePort.send({
              'type': 'room-handoff-ready',
              'owner': 'game',
              'serial': _gameSerial!,
              'ticket': ticket,
            }),
          );
        }
      case 'room-product':
        final product = raw['product'];
        final next = _relay.products[product];
        if (raw['code'] != code ||
            next == null ||
            _visitedProducts.length >= 4 ||
            !_visitedProducts.add(next.multiplayerProduct)) {
          _interrupted(
            epoch,
            RoomProblem.unavailableGame,
            terminal: RoomProblem.unavailableGame,
          );
          return;
        }
        game = next;
        _gameStart = null;
        _nativePairOnly = false;
        _startRequested = false;
        _admitted = true;
        _wantWatch = _wantWatch || raw['spectator'] == true;
        unawaited(_connect());
      case 'chat-status' ||
          'chat-history' ||
          'chat-retract' ||
          'chat-result' ||
          'free-chat' ||
          'quick-chat':
        final current = snapshot;
        if (!connected || current == null) return;
        final isSpectator = raw['spectator'] == true;
        chat.receive(
          raw,
          room: _roomId,
          serial: current.serial,
          localClient: _clientId,
          seated: localSeat != null,
          participantName: (seat, client) {
            if (seat == -1 && isSpectator) {
              for (final person in current.spectators) {
                if (person.id == client) {
                  return person.name;
                }
              }
            } else if (seat >= 0 && seat < current.seats.length) {
              final player = current.seats[seat];
              if (player?.id == client) {
                return player!.name.isEmpty ? 'P${seat + 1}' : player.name;
              }
            }
            return null;
          },
        );
      case 'error':
        if (raw['code'] == 'movement-policy') {
          final seat = _unrestrictedSeatAttempt;
          _unrestrictedSeatAttempt = null;
          if (seat != null && raw['seat'] == seat && _seatAvailable(seat)) {
            unawaited(_takeSeat(seat, relayRequiresCompatibleMode: true));
          } else {
            _setNotice(RoomProblem.movementRequired);
            notifyListeners();
          }
          return;
        }
        final message = cleanLabel(raw['error'], 120);
        _phase = _phase.withNotice(
          RoomProblem.rejected,
          serverDetail: message.isEmpty ? null : message,
        );
        notifyListeners();
      case 'state' || 'start' || 'spectator-start' || 'spectator-waiting':
        final updated = RoomSnapshot.parse(raw['room'], game);
        if (updated == null) return;
        if (raw['type'] == 'state') {
          final capabilities = raw['roomDirectory'];
          if (capabilities is Map && capabilities['runReturn'] == true) {
            _supportsRunReturn = true;
          }
          if (raw['roomHandoff'] == 1) _supportsHandoff = true;
        }
        if (updated.waiting || updated.serial != _returnedSerial) {
          _returnedSerial = null;
          _reportedReturnChannel = null;
        }
        final first = !connected;
        final previousSeat = localSeat;
        final wasWatching = watching;
        final previous = snapshot;
        // A redirect changes the target, but only a snapshot admits the
        // invitation. A later deliberate product change may return here.
        final firstAdmission = previous == null;
        if (first) {
          _visitedProducts
            ..clear()
            ..add(game.multiplayerProduct);
        }
        final wasRestricted = restrictsMovement;
        final nextRole = RoomRole.of(updated, _clientId);
        final sameSeat = nextRole is RoomSeated && nextRole.seat == previousSeat;
        final sameObserver = nextRole is RoomSpectating && wasWatching;
        final sameRun = previous?.serial == updated.serial;
        // A spectator only owns the stream until leaving it. A new seat
        // or a new run must never inherit the previous launch parameters.
        var watchReady = sameRun && sameObserver && _phase.watchReady;
        if (!sameRun || (!sameSeat && !sameObserver)) _gameStart = null;
        if (raw['type'] == 'spectator-waiting' || updated.waiting) {
          watchReady = false;
          _gameStart = null;
          _startRequested = false;
        } else {
          // Relay broadcasts start once. On reconnect, only the player
          // retained in that exact seat can recover it from a starting state.
          final missedStart = first &&
              sameSeat &&
              raw['type'] == 'state' &&
              previous != null &&
              previous.waiting &&
              updated.serial > previous.serial &&
              updated.phase == 'starting';
          final playerStart = raw['type'] == 'start' && nextRole is RoomSeated;
          final spectatorStart =
              raw['type'] == 'spectator-start' && nextRole is RoomSpectating;
          final announced = (playerStart || spectatorStart) &&
              raw['serial'] == updated.serial;
          if (updated.serial > 0 && (missedStart || announced)) {
            _gameStart = raw['room'] as Map<String, dynamic>;
            watchReady = spectatorStart;
          }
        }
        _phase = RoomLive(
          snapshot: updated,
          role: nextRole,
          watchReady: watchReady,
          notice: _phase.notice,
          serverDetail: _phase.serverDetail,
        );
        final pendingSeat = _pendingSeat;
        // A move away and back can leave the same seat number and run.
        // Invalidate pending input as soon as that ownership changes.
        if (first ||
            previousSeat != localSeat ||
            wasWatching != watching ||
            !sameRun ||
            previous?.waiting != updated.waiting ||
            (pendingSeat != null && !_seatAvailable(pendingSeat))) {
          _seatRevision++;
          _pendingSeat = null;
          _unrestrictedSeatAttempt = null;
        } else if (_unrestrictedSeatAttempt case final seat?
            when !_seatAvailable(seat)) {
          _unrestrictedSeatAttempt = null;
        }
        _connecting = false;
        _admitted = true;
        _attempt = 0;
        _deadline?.cancel();

        if (first) {
          if (raw['accountChallenge'] case final String challenge
              when challenge.length <= 128 && identityTicket != null) {
            unawaited(_registerIdentity(epoch, challenge));
          }
          if (_seatOnAdmission case final int seat) {
            _seatOnAdmission = null;
            if (localSeat == null) takeSeat(seat);
          } else if (_wantWatch && !watching && localSeat == null) {
            spectate();
          } else if (firstAdmission &&
              _request.autoSeat &&
              !watching &&
              localSeat == null) {
            final empty = updated.seats.indexWhere((seat) => seat == null);
            if (updated.waiting && empty >= 0) {
              takeSeat(empty);
            } else if (game.id != 'th09') {
              spectate();
            }
          }
        } else {
          _wantWatch = watching;
        }
        _recheckTransport();
        _reportGameReturn();
        notifyListeners();
        if (!wasRestricted && restrictsLocalMovement && updated.waiting) {
          onMovementRestricted?.call();
        }
    }
  }

  Future<void> _registerIdentity(int epoch, String challenge) async {
    final channel = _channel;
    if (channel == null || _gameOwnsRoom) return;
    try {
      final ticket = await identityTicket!(challenge);
      // The lobby and game can change owners without changing the epoch.
      if (_current(epoch) &&
          _channel == channel &&
          !_gameOwnsRoom &&
          ticket != null) {
        _send({'type': 'account-nickname', 'ticket': ticket});
      }
    } on Exception {
      // The room keeps the Relay's guest identity if account binding fails.
    }
  }

  bool _send(Map<String, Object> value) {
    if (_gameOwnsRoom && _gameSerial != null) {
      unawaited(_gamePort.send(value));
      return true;
    }
    final channel = _channel;
    // Relay can close the old socket before the game has forwarded its
    // acknowledgement. Hold only an unsent chat for this run, never replay
    // commands that may already have reached the room.
    if (_takingGameRoom &&
        channel?.isOpen != true &&
        value['serial'] == _gameSerial &&
        (value['type'] == 'free-chat' || value['type'] == 'quick-chat')) {
      if (_handoffChat != null) return false;
      _handoffChat = value;
      return true;
    }
    if (!connected || channel == null || !channel.isOpen) return false;
    _phase = _phase.withNotice(null);
    try {
      channel.send(value);
      return true;
    } on Object {
      _interrupted(_epoch, RoomProblem.rejected);
      return false;
    }
  }

  void _commandsChanged() => notifyListeners();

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
