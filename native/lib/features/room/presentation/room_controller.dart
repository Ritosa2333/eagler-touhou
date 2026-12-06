import 'dart:async';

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
  bool _takingSeat = false;
  int? _unrestrictedSeatAttempt;
  int _movementRevision = 0;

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
    if (!_closed && connected) unawaited(_connect());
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
    return _relay.endpoint.replace(
      fragment: '',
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
        (frame) => _receive(epoch, frame),
        onError: (Object _) => _interrupted(epoch, RoomProblem.disconnected),
        onDone: () => _interrupted(
          epoch,
          RoomProblem.disconnected,
          terminal: RoomProblem.terminal(
            channel.closeCode,
            channel.closeReason,
          ),
        ),
        cancelOnError: true,
      );
    } on TimeoutException {
      _interrupted(epoch, RoomProblem.timeout);
    } on Object {
      _interrupted(epoch, RoomProblem.disconnected);
    }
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
        final first = !connected;
        final firstAdmission = !_admitted;
        final wasRestricted = restrictsMovement;
        var watchReady = _phase.watchReady;
        if (raw['type'] == 'spectator-start') watchReady = true;
        if (raw['type'] == 'spectator-waiting' || updated.waiting) {
          watchReady = false;
        }
        _phase = RoomLive(
          snapshot: updated,
          role: RoomRole.of(updated, _clientId),
          watchReady: watchReady,
          notice: _phase.notice,
          serverDetail: _phase.serverDetail,
        );
        if (_unrestrictedSeatAttempt case final seat?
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
        notifyListeners();
        if (!wasRestricted && restrictsLocalMovement && updated.waiting) {
          onMovementRestricted?.call();
        }
    }
  }

  Future<void> _registerIdentity(int epoch, String challenge) async {
    try {
      final ticket = await identityTicket!(challenge);
      if (_current(epoch) && ticket != null) {
        _send({'type': 'account-nickname', 'ticket': ticket});
      }
    } on Exception {
      // The room keeps the Relay's guest identity if account binding fails.
    }
  }

  bool _send(Map<String, Object> value) {
    final channel = _channel;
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

  bool _seatAvailable(int index) {
    final state = snapshot;
    return connected &&
        state != null &&
        state.waiting &&
        index >= 0 &&
        index < state.seats.length &&
        state.seats[index] == null;
  }

  Future<void> takeSeat(int index) => _takeSeat(index);

  Future<void> _takeSeat(
    int index, {
    bool relayRequiresCompatibleMode = false,
  }) async {
    if (_takingSeat || !_seatAvailable(index)) return;
    final epoch = _epoch;
    _takingSeat = true;
    try {
      var input = await readInput(
        game,
        restrictMovement: restrictsMovement || relayRequiresCompatibleMode,
      );
      if (!_current(epoch) || !_seatAvailable(index) || input == null) return;
      if (restrictsMovement && input.movementMode == 'touch-unlimited') {
        input = await readInput(game, restrictMovement: true);
      }
      if (!_current(epoch) || !_seatAvailable(index) || input == null) return;
      if ((restrictsMovement || relayRequiresCompatibleMode) &&
          input.movementMode == 'touch-unlimited') {
        return;
      }
      final sent = _send({
        'type': 'take-seat',
        'seat': index,
        'loadout': 0,
        'movementMode': input.movementMode,
        'touchEnabled': input.touchEnabled,
      });
      _unrestrictedSeatAttempt = sent && input.movementMode == 'touch-unlimited'
          ? index
          : null;
    } on Exception {
      if (_current(epoch)) {
        _setNotice(RoomProblem.rejected);
        notifyListeners();
      }
    } finally {
      _takingSeat = false;
    }
  }

  Future<void> refreshMovement() async {
    final seat = localSeat;
    if (!connected || seat == null || snapshot?.waiting != true) return;
    final epoch = _epoch;
    final revision = ++_movementRevision;
    try {
      final input = await readInput(game, restrictMovement: false);
      if (!_current(epoch) ||
          revision != _movementRevision ||
          localSeat != seat ||
          snapshot?.waiting != true ||
          input == null ||
          restrictsMovement && input.movementMode == 'touch-unlimited') {
        return;
      }
      _send({
        'type': 'movement',
        'movementMode': input.movementMode,
        'touchEnabled': input.touchEnabled,
      });
    } on Exception {
      if (_current(epoch) && revision == _movementRevision) {
        _setNotice(RoomProblem.rejected);
        notifyListeners();
      }
    }
  }

  void standUp() {
    if (snapshot?.waiting == true && localSeat != null) {
      _send({'type': 'stand-up'});
    }
  }

  void spectate() {
    if (watching || localSeat != null && snapshot?.waiting != true) return;
    _send({'type': 'spectate'});
  }

  void stopSpectating() {
    if (watching) _send({'type': 'leave-spectator'});
  }

  void changeOptions(
    RoomOptions options, {
    Map<RoomRule, Object> rules = const {},
  }) {
    final current = snapshot;
    if (!ownsRoom || current == null || !current.waiting) return;
    final ruleChanges = {
      for (final entry in rules.entries)
        if (current.rules.containsKey(entry.key) &&
            entry.key.parse(entry.value, game) != null &&
            current.rules[entry.key] != entry.value)
          entry.key.name: entry.value,
    };
    if (options == current.options && ruleChanges.isEmpty) return;
    _send({
      'type': 'settings',
      'playerCount': options.players,
      'difficulty': options.difficulty,
      'visibility': options.private ? 'private' : 'public',
      'disableCheatMovement': options.limitMovement,
      if (game.id == 'th09') 'unrated': options.unrated,
      ...ruleChanges,
    });
  }

  void changeTiming(RoomTiming timing) {
    final current = snapshot;
    final policy = game.multiplayerRules?.timing;
    final frames = timing.frames;
    if (!ownsRoom ||
        current == null ||
        !current.waiting ||
        current.timing == null ||
        current.timing == timing ||
        policy == null ||
        (timing.rollback && !policy.rollback) ||
        (frames != null && (frames < 0 || frames > policy.manualDelayLimit))) {
      return;
    }
    _send({
      'type': 'timing-settings',
      'rollbackEnabled': timing.rollback,
      'timingChoice': frames ?? 'auto',
    });
  }

  void manageSeat(int seat, String id, {required bool remove}) {
    final state = snapshot;
    if (!ownsRoom ||
        state == null ||
        !state.waiting ||
        seat < 1 ||
        seat >= state.seats.length ||
        state.seats[seat]?.id != id) {
      return;
    }
    _send({
      'type': remove ? 'remove-player' : 'move-player-to-spectator',
      'seat': seat,
      'clientId': id,
    });
  }

  void removeSpectator(String id) {
    if (!ownsRoom ||
        snapshot?.waiting != true ||
        snapshot?.spectators.any((entry) => entry.id == id) != true) {
      return;
    }
    _send({'type': 'remove-spectator', 'clientId': id});
  }

  void _interrupted(int epoch, RoomProblem problem, {RoomProblem? terminal}) {
    if (!_current(epoch)) return;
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
