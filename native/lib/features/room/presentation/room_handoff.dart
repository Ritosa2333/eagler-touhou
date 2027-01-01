part of 'room_controller.dart';

extension _RoomHandoff on RoomController {
  // The text timeout can fire while the game is still taking the room.
  // A timed-out draft must neither go out later nor block a fresh attempt.
  Map<String, Object>? get _pendingHandoffChat {
    final frame = _handoffChat;
    if (frame?['type'] == 'free-chat' && !chat.busy) return null;
    return frame;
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

  void _clearHandoffRequest() {
    _takingGameRoom = false;
    _handoffRetried = false;
    _handoffRetryDelay?.cancel();
    _handoffRetryDelay = null;
  }

  // An in-place restart changes the Relay run, not the launcher invocation
  // whose completion owns this process. Keep its verified generation too.
  void _bindGame(int serial) {
    final start = _gameStart;
    _gameBinding = (
      serial: serial,
      seat: localSeat,
      generation: switch (start) {
        {'startSerial': final int run, 'runtimeGeneration': final String id}
            when run == serial =>
          id,
        _ => null,
      },
    );
    _gameSerial = serial;
    _gamePort.observe(_receiveGameFrame);
  }

  void _endGameHandoff() {
    _gameSerial = null;
    _gameBinding = null;
    _gameReady = false;
    _clearHandoffRequest();
    _gameOwnsRoom = false;
    _handoffChat = null;
    _gamePort.observe(null);
  }

  void _requestGameHandoff({bool retry = false}) {
    final serial = _gameSerial;
    if (!_gameReady ||
        serial == null ||
        !connected ||
        !_supportsHandoff ||
        snapshot?.serial != serial ||
        snapshot?.waiting != false ||
        localSeat != _gameBinding?.seat ||
        (localSeat == null && !watching) ||
        _channel?.isOpen != true ||
        _handoffRetryDelay != null ||
        (retry && _handoffRetried) ||
        _gameOwnsRoom) {
      return;
    }
    // Relay cannot transfer a pending message or report. Wait for it to
    // finish before spending the one automatic retry on a fresh ticket.
    if (!retry || !chat.busy) {
      _takingGameRoom = _send({
        'type': 'prepare-room-handoff',
        'serial': serial,
        'owner': 'game',
      });
      if (!_takingGameRoom) return;
      _handoffRetried = retry;
    }
    // RoomHost announces readiness once. A delayed ACK stays valid. A new
    // ready can request another handoff after the existing cooldown.
    _handoffRetryDelay = Timer(const Duration(seconds: 6), () {
      _handoffRetryDelay = null;
      if (!_takingGameRoom) _requestGameHandoff(retry: true);
    });
  }

  void _adoptRestart(Map<String, dynamic> frame, int serial) {
    final binding = _gameBinding;
    final previous = snapshot;
    final room = frame['room'];
    if (!_gameOwnsRoom ||
        !connected ||
        binding == null ||
        binding.generation == null ||
        previous == null ||
        previous.waiting ||
        previous.serial != serial ||
        frame['serial'] is! int ||
        frame['serial'] != serial + 1 ||
        room is! Map<String, dynamic> ||
        _roomInstance == null ||
        room['roomInstance'] != _roomInstance ||
        room['runtimeGeneration'] != binding.generation ||
        room['restartFrom'] is! int ||
        room['restartFrom'] != serial) {
      return;
    }
    final next = RoomSnapshot.parse(room, game);
    if (next == null ||
        next.phase != 'starting' ||
        next.serial != serial + 1 ||
        next.settingsVersion != previous.settingsVersion ||
        next.seats.length != previous.seats.length ||
        localSeat != binding.seat) {
      return;
    }
    for (var i = 0; i < next.seats.length; i++) {
      final id = next.seats[i]?.id;
      if (id == null || id != previous.seats[i]?.id) return;
    }
    if (binding.seat == null &&
        (!watching ||
            _watchCancelled ||
            RoomRole.of(next, _clientId) is! RoomSpectating)) {
      return;
    }

    // The game already took this start. Publish only the new room state,
    // so exiting the process cannot schedule another launch of the same run.
    _gameSerial = next.serial;
    _receiveSnapshot(_epoch, {'type': 'state', 'room': room});
  }

  void _receiveGameFrame(Map<String, dynamic> frame) {
    final serial = _gameSerial;
    if (_closed || _phase is RoomClosed || serial == null) return;
    switch (frame['type']) {
      case 'start' when frame['nativeRestart'] == true:
        _adoptRestart(frame, serial);
      case 'room-game-ready':
        if (frame['serial'] == serial && !_gameOwnsRoom) {
          _gameReady = true;
          _requestGameHandoff();
        }
      case 'room-game-disconnected':
        if (frame['serial'] != serial || !_gameOwnsRoom) return;
        // Only the lobby socket was lost. Restore it under the launcher's
        // identity and obtain a new ticket for the still running game.
        _gameOwnsRoom = false;
        _gameReady = true;
        _interrupted(_epoch, RoomProblem.disconnected);
      case 'room-handoff-result':
        if (!_takingGameRoom || frame['serial'] != serial) return;
        if (frame['ok'] == false) {
          _handoffChat = null;
          if (_channel == null) {
            _interrupted(_epoch, RoomProblem.disconnected);
          } else {
            _takingGameRoom = false;
            _requestGameHandoff(retry: true);
          }
          return;
        }
        if (frame['ok'] != true || frame['owner'] != 'game') return;
        _clearHandoffRequest();
        _gameOwnsRoom = true;
        _gameReady = false;
        // The game's ACK may beat both messages on the old socket.
        unawaited(_retireSocket());
        final pending = _pendingHandoffChat;
        _handoffChat = null;
        if (pending != null && snapshot?.serial == serial) _send(pending);
      case 'room-handoff-ready':
        if (frame['ticket'] case final String ticket
            when _gameOwnsRoom &&
                frame['owner'] == 'lobby' &&
                frame['serial'] == serial) {
          unawaited(_takeRoomBack(ticket, serial));
        }
      default:
        if (!_takingGameRoom && !_gameOwnsRoom) return;
        if (frame['serial'] case final int run when run != serial) return;
        if (frame['room'] case {'startSerial': final int run} when run != serial) {
          return;
        }
        _receive(_epoch, frame);
    }
  }

  Future<void> _takeRoomBack(String ticket, int serial) async {
    if (!RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(ticket)) return;
    final epoch = _epoch;
    RoomChannel? candidate;
    StreamSubscription<Map<String, dynamic>>? listening;
    var accepted = false;
    final decision = Completer<void>();
    final frames = <Map<String, dynamic>>[];
    try {
      final address = _address();
      candidate = await repository.connect(
        address.replace(
          queryParameters: {...address.queryParameters, 'intent': 'handoff'},
        ),
        origin: _relay.origin.origin,
      );
      final channel = candidate;
      if (!_current(epoch) || _gameSerial != serial) return;
      listening = channel.frames.listen(
        (frame) {
          if (!_current(epoch)) return;
          if (accepted) {
            if (_channel == channel) _receive(epoch, frame);
          } else if (frame['type'] == 'room-handoff-result') {
            if (frame['ok'] == true &&
                frame['owner'] == 'lobby' &&
                frame['serial'] == serial &&
                _gameSerial == serial) {
              accepted = true;
              _channel = channel;
              _events = listening;
              _gameOwnsRoom = false;
              for (final initial in frames) {
                _receive(epoch, initial);
              }
            }
            if (!decision.isCompleted) decision.complete();
          } else if (frames.length < 32) {
            frames.add(frame);
          }
        },
        onError: (Object _) {
          if (accepted) _socketEnded(epoch, channel);
          if (!decision.isCompleted) decision.complete();
        },
        onDone: () {
          if (accepted) _socketEnded(epoch, channel);
          if (!decision.isCompleted) decision.complete();
        },
      );
      channel.send({'type': 'complete-room-handoff', 'ticket': ticket});
      await decision.future.timeout(const Duration(seconds: 2));
    } on Exception {
      // The game can still exit through the ordinary reconnect path.
    } finally {
      if (!accepted) {
        await listening?.cancel();
        await candidate?.close();
      }
    }
  }
}
