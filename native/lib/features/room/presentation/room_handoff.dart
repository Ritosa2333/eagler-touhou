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
    _handoffRetryDelay?.cancel();
    _handoffRetryDelay = null;
  }

  void _endGameHandoff() {
    _gameSerial = null;
    _gameSeat = null;
    _gameReady = false;
    _clearHandoffRequest();
    _gameOwnsRoom = false;
    _handoffChat = null;
    _gamePort.observe(null);
  }

  void _requestGameHandoff() {
    final serial = _gameSerial;
    if (!_gameReady ||
        serial == null ||
        !connected ||
        !_supportsHandoff ||
        snapshot?.serial != serial ||
        snapshot?.waiting != false ||
        localSeat != _gameSeat ||
        (localSeat == null && !watching) ||
        _channel?.isOpen != true ||
        _handoffRetryDelay != null ||
        _gameOwnsRoom) {
      return;
    }
    _takingGameRoom = _send({
      'type': 'prepare-room-handoff',
      'serial': serial,
      'owner': 'game',
    });
    if (_takingGameRoom) {
      // A repeated ready may retry after six seconds. The original offer can
      // still succeed, so keep accepting this run's ACK in either socket order.
      _handoffRetryDelay = Timer(
        const Duration(seconds: 6),
        () => _handoffRetryDelay = null,
      );
    }
  }

  void _receiveGameFrame(Map<String, dynamic> frame) {
    final serial = _gameSerial;
    if (_closed || _phase is RoomClosed || serial == null) return;
    switch (frame['type']) {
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
        if (_takingGameRoom && frame['serial'] == serial) {
          _clearHandoffRequest();
          _gameOwnsRoom = frame['ok'] == true && frame['owner'] == 'game';
          if (_gameOwnsRoom) {
            _gameReady = false;
            // The game's ACK may beat both messages on the old socket.
            unawaited(_retireSocket());
          }
          final pending = _pendingHandoffChat;
          _handoffChat = null;
          if (_gameOwnsRoom && pending != null && snapshot?.serial == serial) {
            _send(pending);
          } else if (!_gameOwnsRoom && _channel == null) {
            _interrupted(_epoch, RoomProblem.disconnected);
          }
        }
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
