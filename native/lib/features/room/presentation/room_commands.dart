part of 'room_controller.dart';

extension RoomCommands on RoomController {
  bool _seatAvailable(int index) {
    final state = snapshot;
    return connected &&
        state != null &&
        state.waiting &&
        index >= 0 &&
        index < state.seats.length &&
        state.seats[index] == null;
  }

  // A watch connection consumes the spectator stream, not a player link.
  bool get _unsupportedTransport {
    final seats = snapshot?.seats;
    final local = localSeat;
    if (!_nativePairOnly || local == null || seats == null) return false;
    return seats.length != 2 || seats[1 - local]?.nativeRuntime == false;
  }

  bool checkNativeBuild(NativeRoomBuild build) {
    final previous = notice;
    _nativePairOnly = build.webRtc == false;
    _recheckTransport();
    if (notice != previous) _roomChanged();
    return !_unsupportedTransport;
  }

  void _recheckTransport() {
    final state = snapshot;
    final seat = localSeat;
    if (state == null || seat == null || !_unsupportedTransport) {
      _cancelInFlight = false;
      if (notice == RoomProblem.webRtcRequired) _setNotice(null);
      return;
    }
    if (state.waiting) {
      if (state.seats[seat]?.ready != true) {
        _cancelInFlight = false;
      } else if (!_cancelInFlight) {
        _cancelInFlight = _send({
          'type': 'set-ready',
          'ready': false,
          'nativeRuntime': true,
        });
      }
    } else if (_gameSerial == null && _gameStart != null) {
      // The other seat can change between preparation and the start frame.
      _gameStart = null;
      gameReturned(state.serial, launchFailed: true);
    }
    // A successful send clears old notices, including when we cancel readiness.
    if (connected) _setNotice(RoomProblem.webRtcRequired);
  }

  // Only mixed pairs negotiate ICE. Native pairs use the UDP transport.
  bool get canChooseStartupRoute {
    final state = snapshot;
    final seat = localSeat;
    return connected && !_nativePairOnly && seat != null && state != null &&
        state.waiting && state.seats.length == 2 &&
        state.seats[1 - seat]?.nativeRuntime == false &&
        state.startupRoutes.contains('auto') && state.startupRoutes.length > 1;
  }

  void setStartupRoute(String route) {
    if (canChooseStartupRoute && snapshot!.startupRoutes.contains(route)) {
      _send({'type': 'startup-route', 'route': route});
    }
  }

  bool get canStart =>
      !_unsupportedTransport &&
      ownsRoom &&
      snapshot?.seats.every(
            (seat) => seat != null && seat.ready && !seat.offline,
          ) ==
          true;

  // Once ready, the Relay asks both players to verify the agreed program.
  // Do not require a new local build just to cancel readiness or request that check.
  bool actOnPreparedSeat() {
    if (!_supportsProgramCheck || _preparedGeneration == null) return false;
    return _actOnReadySeat();
  }

  bool _actOnReadySeat() {
    final seat = localSeat;
    if (!connected ||
        seat == null ||
        snapshot?.waiting != true ||
        snapshot?.seats[seat]?.ready != true) {
      return false;
    }
    if (canStart) {
      _startNativeGame();
    } else {
      _send({'type': 'set-ready', 'ready': false, 'nativeRuntime': true});
    }
    return true;
  }

  Future<void> prepareNativeGame(NativeRoomBuild build) async {
    final epoch = _epoch;
    final seat = localSeat;
    final seatRevision = _seatRevision;
    final settingsVersion = snapshot?.settingsVersion;
    if (!connected || snapshot?.waiting != true || seat == null) return;
    if (!checkNativeBuild(build)) return;
    if (_actOnReadySeat()) return;
    final input = await readInput(
      game,
      restrictMovement: restrictsLocalMovement,
    );
    if (!_current(epoch) ||
        seatRevision != _seatRevision ||
        snapshot?.settingsVersion != settingsVersion ||
        localSeat != seat ||
        _unsupportedTransport ||
        snapshot?.waiting != true ||
        input == null ||
        restrictsLocalMovement && input.movementMode == 'touch-unlimited') {
      return;
    }
    _send({
      'type': 'resource-progress',
      'status': 'ready',
      'stage': 'runtime',
      'percent': 100,
      'nativeRuntime': true,
    });
    _preparedGeneration = build.generation;
    _send({
      'type': 'set-ready',
      'ready': true,
      'settingsVersion': ?settingsVersion,
      if (_supportsProgramCheck) 'programCheck': true,
      'runtimeGeneration': build.generation,
      'nativeRuntime': true,
      'movementMode': input.movementMode,
      'touchEnabled': input.touchEnabled,
    });
  }

  void _startNativeGame() {
    if (_startRequested || !canStart || snapshot?.waiting != true) return;
    _startRequested = _send({'type': 'start', ...snapshot!.startTiming});
  }

  Map<String, Object>? nativeGameStart(String generation) {
    final start = _gameStart;
    final state = snapshot;
    final seat = localSeat;
    final spectator = seat == null && watching && watchReady;
    if (!connected ||
        _unsupportedTransport ||
        start == null ||
        state == null ||
        state.waiting ||
        (!spectator && _returnedSerial == state.serial) ||
        start['startSerial'] != state.serial ||
        start['runtimeGeneration'] != generation ||
        (!spectator && seat == null)) {
      return null;
    }
    final base = _address();
    final query = {...base.queryParameters}
      ..remove('lobby')
      ..remove('intent')
      ..addAll({
        'run': state.serial.toString(),
        'players': state.seats.length.toString(),
        'runtimeGeneration': generation,
        if (spectator) 'spectator': _clientId else 'player': seat.toString(),
      });
    final gameplay = base.replace(queryParameters: query);
    final signal = base.replace(
      queryParameters: {...query, if (!spectator) 'signal': '1'},
    );
    return {
      'room': {
        for (final key in const [
          'runtimeGeneration',
          'difficulty',
          'adonisMode',
          'inputDelay',
          'inputDelayAuto',
          'predictionReserve',
          'disableLocalChargePriority',
          'reworkPoFV',
          'spectatorTimeline',
          'challengeMode',
          'challengeKeepBullets',
          'chapterThreshold',
          'th19Rules',
        ])
          if (start[key] case final Object value) key: value,
        'spectatorCount': state.spectators.length,
        'seats': [
          for (final player in state.seats) {'loadout': player?.loadout ?? 0},
        ],
      },
      // The launcher knows the site. Neither the relay nor a room frame
      // chooses where a granted recording is posted.
      if (game.id == 'th09' && !spectator) 'replayOrigin': _relay.origin.origin,
      'run': state.serial,
      'seat': seat ?? 0,
      'spectator': spectator,
      'code': code,
      'client': _clientId,
      'gameplay': gameplay.toString(),
      'signal': signal.toString(),
    };
  }

  Future<void> takeSeat(int index) => _takeSeat(index);

  Future<void> _takeSeat(
    int index, {
    bool relayRequiresCompatibleMode = false,
  }) async {
    if (_pendingSeat != null || !_seatAvailable(index)) return;
    final epoch = _epoch;
    final revision = _seatRevision;
    bool current() => _current(epoch) && revision == _seatRevision;
    _pendingSeat = index;
    try {
      var input = await readInput(
        game,
        restrictMovement: restrictsMovement || relayRequiresCompatibleMode,
      );
      if (!current() || !_seatAvailable(index) || input == null) return;
      if (restrictsMovement && input.movementMode == 'touch-unlimited') {
        input = await readInput(game, restrictMovement: true);
      }
      if (!current() || !_seatAvailable(index) || input == null) return;
      if ((restrictsMovement || relayRequiresCompatibleMode) &&
          input.movementMode == 'touch-unlimited') {
        return;
      }
      final sent = _send({
        'type': 'take-seat',
        'nativeRuntime': true,
        'seat': index,
        'loadout': 0,
        'movementMode': input.movementMode,
        'touchEnabled': input.touchEnabled,
      });
      _unrestrictedSeatAttempt = sent && input.movementMode == 'touch-unlimited'
          ? index
          : null;
    } on Exception {
      if (current()) {
        _setNotice(RoomProblem.rejected);
        _roomChanged();
      }
    } finally {
      if (current()) _pendingSeat = null;
    }
  }

  Future<void> refreshMovement() async {
    final seat = localSeat;
    if (!connected || seat == null || snapshot?.waiting != true) return;
    final epoch = _epoch;
    final revision = ++_movementRevision;
    final seatRevision = _seatRevision;
    bool current() =>
        _current(epoch) &&
        seatRevision == _seatRevision &&
        revision == _movementRevision;
    try {
      final input = await readInput(game, restrictMovement: false);
      if (!current() ||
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
      if (current()) {
        _setNotice(RoomProblem.rejected);
        _roomChanged();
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
    if (_send({'type': 'spectate'})) {
      _watchCancelled = false;
      _wantWatch = true;
    }
  }

  void stopSpectating() {
    final live = _phase;
    if (live is! RoomLive || !watching || !_send({'type': 'leave-spectator'})) {
      return;
    }
    // Revoke the launch before Relay confirms the change of membership.
    _watchCancelled = true;
    _wantWatch = false;
    _gameStart = null;
    _phase = RoomLive(
      snapshot: live.snapshot,
      role: live.role,
      watchReady: false,
    );
    _roomChanged();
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
}
