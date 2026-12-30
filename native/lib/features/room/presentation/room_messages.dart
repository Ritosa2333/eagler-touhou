part of 'room_controller.dart';

/// Handle Relay messages arriving on either the lobby or the game's connection.
extension _RoomMessages on RoomController {
  void _receive(int epoch, Map<String, dynamic> raw) {
    if (!_current(epoch)) return;

    switch (raw['type']) {
      case 'verify-program':
        unawaited(_verifyProgram(epoch, raw));
      case 'room-handoff-result':
        // Relay also confirms the transfer on the old launcher socket.
        // Stop sending there even if the close frame is lost. The game
        // still has to acknowledge before it receives any queued chat.
        if (_takingGameRoom &&
            raw['ok'] == true &&
            raw['owner'] == 'game' &&
            raw['serial'] == _gameSerial) {
          unawaited(_retireSocket());
        }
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
        if (!_acceptInstance(epoch, raw['roomInstance'])) return;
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
        _previousBinding = localSeat == null ? null : _currentBinding;
        _currentBinding = null;
        game = next;
        _preferredLoadout = null;
        _gameStart = null;
        _preparedGeneration = null;
        _nativePairOnly = false;
        _startRequested = false;
        _admitted = true;
        // A redirect can still describe the role we just asked to leave.
        if (!_watchCancelled && raw['spectator'] == true) _wantWatch = true;
        unawaited(_connect());
      case 'chat-status' ||
          'chat-history' ||
          'chat-retract' ||
          'chat-result' ||
          'free-chat' ||
          'quick-chat':
        _receiveChat(raw);
      case 'error':
        if (raw['code'] == 'movement-policy') {
          _movementRefused(raw['seat']);
          return;
        }
        _pendingLoadout = null;
        final message = cleanLabel(raw['error'], 120);
        _phase = _phase.withNotice(
          RoomProblem.rejected,
          serverDetail: message.isEmpty ? null : message,
        );
        _roomChanged();
      case 'state' || 'start' || 'spectator-start' || 'spectator-waiting':
        _receiveSnapshot(epoch, raw);
    }
  }

  Future<void> _verifyProgram(int epoch, Map<String, dynamic> raw) async {
    final read = readRoomBuild;
    final id = raw['id'];
    final state = snapshot;
    final seat = localSeat;
    final generation = _preparedGeneration;
    if (!_supportsProgramCheck ||
        read == null ||
        !connected ||
        state == null ||
        !state.waiting ||
        seat == null ||
        state.seats[seat]?.ready != true ||
        generation == null ||
        id is! String ||
        id.isEmpty ||
        id.length > 64 ||
        id == _programCheckId ||
        _roomInstance == null ||
        raw['roomInstance'] != _roomInstance ||
        state.settingsVersion == null ||
        raw['settingsVersion'] != state.settingsVersion ||
        raw['serial'] != state.serial + 1) {
      return;
    }
    _programCheckId = id;
    final revision = _seatRevision;
    var ok = false;
    try {
      if (raw['runtimeGeneration'] == generation) {
        final build = await read(game);
        ok = build != null &&
            build.generation == generation &&
            (build.webRtc != false ||
                state.seats.length == 2 &&
                    state.seats[1 - seat]?.nativeRuntime == true);
      }
    } on Exception {
      // A missing or invalid native runtime must cancel this start.
    }
    if (_current(epoch) &&
        _programCheckId == id &&
        revision == _seatRevision &&
        localSeat == seat &&
        snapshot?.waiting == true &&
        snapshot?.seats[seat]?.ready == true &&
        snapshot?.settingsVersion == state.settingsVersion &&
        snapshot?.serial == state.serial) {
      _send({'type': 'program-checked', 'id': id, 'ok': ok});
    }
  }

  void _receiveChat(Map<String, dynamic> raw) {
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
  }

  // Legacy Relays omit this field. Once a room has supplied it, a reused
  // code or a response without the binding cannot resume this session.
  bool _acceptInstance(int epoch, Object? value) {
    if (value == _roomInstance) return true;
    if (_roomInstance == null &&
        value is String &&
        RegExp(r'^[a-zA-Z0-9_-]{1,64}$').hasMatch(value)) {
      _roomInstance = value;
      return true;
    }
    _interrupted(
      epoch,
      RoomProblem.unavailable,
      terminal: RoomProblem.unavailable,
    );
    return false;
  }

  void _receiveSnapshot(int epoch, Map<String, dynamic> raw) {
    final room = raw['room'];
    if (room is! Map<String, dynamic>) return;
    final updated = RoomSnapshot.parse(room, game);
    if (updated == null || !_acceptInstance(epoch, room['roomInstance'])) return;
    final previous = snapshot;
    final spectatorNotice =
        raw['type'] == 'spectator-start' || raw['type'] == 'spectator-waiting';
    // Older relays reset settingsVersion on a product switch. Keep the
    // previous baseline until the new product has a valid first snapshot.
    final product = game.multiplayerProduct;
    final previousVersion =
        product == _snapshotProduct ? previous?.settingsVersion : null;
    if (previous != null &&
        (updated.serial < previous.serial ||
            (updated.settingsVersion ?? 0) < (previousVersion ?? 0) ||
            updated.serial == previous.serial &&
                previous.waiting &&
                !updated.waiting)) {
      return;
    }
    if (raw['type'] != 'state' &&
        (raw['serial'] != updated.serial || updated.serial < 1)) {
      return;
    }
    if (spectatorNotice &&
        (_watchCancelled ||
            (localSeat != null &&
                previous?.waiting == false &&
                previous?.serial == updated.serial))) {
      return;
    }
    if (raw['type'] == 'state') {
      final capabilities = raw['roomDirectory'];
      // Only the personal state carries a binding. Ordinary broadcasts must
      // not erase it, and an older Relay must not inherit a previous one.
      if (!connected || capabilities != null) {
        if (_snapshotProduct == product) _previousBinding = null;
        _currentBinding = switch (capabilities) {
          {'recoveryToken': final String token} =>
            (product: product, code: code, token: token),
          _ => null,
        };
      }
      if (capabilities is Map && capabilities['runReturn'] == true) {
        _supportsRunReturn = true;
      }
      if (capabilities is Map &&
          capabilities['programCheck'] == true &&
          readRoomBuild != null &&
          const {
            'th08mp',
            'th09mp',
            'th10mp',
            'th11mp',
            'th12mp',
            'th15mp',
            'th17mp',
          }.contains(game.multiplayerProduct)) {
        _supportsProgramCheck = true;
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
      final missedStart =
          first &&
          sameSeat &&
          raw['type'] == 'state' &&
          previous != null &&
          previous.waiting &&
          updated.serial > previous.serial &&
          updated.phase == 'starting';
      final playerStart = raw['type'] == 'start' && nextRole is RoomSeated;
      final spectatorStart =
          raw['type'] == 'spectator-start' && nextRole is RoomSpectating;
      if (missedStart || playerStart || spectatorStart) {
        _gameStart = room;
        watchReady = spectatorStart;
      }
    }
    _snapshotProduct = product;
    _phase = RoomLive(
      snapshot: updated,
      role: nextRole,
      watchReady: watchReady,
      notice: _phase.notice,
      serverDetail: _phase.serverDetail,
    );
    if (!sameSeat ||
        !sameRun ||
        !updated.waiting ||
        previous?.settingsVersion != updated.settingsVersion ||
        previousSeat != null &&
            previous?.seats[previousSeat]?.ready == true &&
            updated.seats[previousSeat]?.ready != true) {
      _programCheckId = null;
      _preparedGeneration = null;
    }
    _updateSeatRequests(
      changedRole: previousSeat != localSeat || wasWatching != watching,
      changedRun: first || !sameRun || previous?.waiting != updated.waiting,
    );
    _connecting = false;
    _admitted = true;
    _attempt = 0;
    _deadline?.cancel();

    Future<void>? registration;
    if (localSeat != null) {
      _watchCancelled = false;
      _wantWatch = false;
    }
    if (first) {
      if (raw['accountChallenge'] case final String challenge
          when challenge.length <= 128 && identityTicket != null) {
        registration = _registerIdentity(epoch, challenge);
      }
      _restoreRole(updated, firstAdmission: firstAdmission);
    } else {
      _wantWatch = watching && !_watchCancelled;
    }
    _recheckTransport();
    _reportGameReturn();
    if (_gameReady && (first || watching && !wasWatching)) {
      if (registration == null) {
        _requestGameHandoff();
      } else {
        unawaited(registration.then((_) {
          if (_current(epoch)) _requestGameHandoff();
        }));
      }
    }
    _roomChanged();
    if (!wasRestricted && restrictsLocalMovement && updated.waiting) {
      onMovementRestricted?.call();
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
      if (value['serial'] case final int run when run != _gameSerial) {
        return false;
      }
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
      if (_pendingHandoffChat != null) return false;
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
}
