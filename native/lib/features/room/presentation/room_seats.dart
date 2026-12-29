part of 'room_controller.dart';

// Input settings and movement confirmation belong to the player. While
// reading them, a second click only changes the desired destination.
class _SeatRequest {
  _SeatRequest(this.seat);
  int seat;
}

extension _RoomSeats on RoomController {
  bool _seatAvailable(int index) {
    final state = snapshot;
    return connected &&
        state != null &&
        state.waiting &&
        index >= 0 &&
        index < state.seats.length &&
        state.seats[index] == null;
  }

  // A roster can briefly place us on our last choice while an earlier
  // request to move away is still in flight (P2, P3, P2). Only continue
  // that existing choice. New clicks still have to target an empty seat.
  bool _canFinishSeatChoice(int seat) =>
      _seatAvailable(seat) ||
      connected &&
          snapshot?.waiting == true &&
          localSeat == seat &&
          _requestedSeats.keys.any((target) => target != seat);

  bool _finishSeatRequest(Object? seat) {
    if (seat is! int) return false;
    final count = _requestedSeats[seat];
    if (count == null) return false;
    if (count == 1) {
      _requestedSeats.remove(seat);
    } else {
      _requestedSeats[seat] = count - 1;
    }
    return true;
  }

  void _cancelSeatRequest() {
    _pendingSeat = null;
    _requestedSeats.clear();
    _unrestrictedSeatAttempt = null;
  }

  Future<void> _takeSeat(
    int index, {
    bool relayRequiresCompatibleMode = false,
  }) async {
    if (!_seatAvailable(index)) return;
    _unrestrictedSeatAttempt = null;
    if (_pendingSeat case final pending?) {
      pending.seat = index;
      return;
    }
    final epoch = _epoch;
    final request = _pendingSeat = _SeatRequest(index);
    bool current() => _current(epoch) && identical(_pendingSeat, request);
    try {
      var input = await readInput(
        game,
        restrictMovement: restrictsMovement || relayRequiresCompatibleMode,
      );
      if (!current() || input == null || !_canFinishSeatChoice(request.seat)) {
        return;
      }
      if (restrictsMovement && input.movementMode == 'touch-unlimited') {
        input = await readInput(game, restrictMovement: true);
      }
      final seat = request.seat;
      if (!current() || !_canFinishSeatChoice(seat) || input == null) return;
      if ((restrictsMovement || relayRequiresCompatibleMode) &&
          input.movementMode == 'touch-unlimited') {
        return;
      }
      final sent = _send({
        'type': 'take-seat',
        'nativeRuntime': true,
        'seat': seat,
        'loadout': 0,
        'movementMode': input.movementMode,
        'touchEnabled': input.touchEnabled,
      });
      if (sent) _requestedSeats[seat] = (_requestedSeats[seat] ?? 0) + 1;
      _unrestrictedSeatAttempt = sent && input.movementMode == 'touch-unlimited'
          ? seat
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

  void _movementRefused(Object? rejected) {
    final seat = _unrestrictedSeatAttempt;
    // An earlier refusal must not consume the newer seat's retry.
    if (_finishSeatRequest(rejected) &&
        (rejected != seat || _requestedSeats.containsKey(rejected))) {
      return;
    }
    if (seat != null && rejected == seat && _seatAvailable(seat)) {
      unawaited(_takeSeat(seat, relayRequiresCompatibleMode: true));
    } else {
      _setNotice(RoomProblem.movementRequired);
      _roomChanged();
    }
  }

  void _updateSeatRequests({
    required bool changedRole,
    required bool changedRun,
  }) {
    final pendingSeat = _pendingSeat?.seat;
    // A Relay acknowledgement for the previous destination may arrive while
    // the next click is checking input. Preserve that click only. A ready
    // vote or movement change is always tied to its original seat.
    final acknowledged = changedRole && _finishSeatRequest(localSeat);
    _requestedSeats.removeWhere(
      (seat, _) => seat != localSeat && !_seatAvailable(seat),
    );
    // Repeated requests for the seat we already occupy no longer represent
    // an intervening move once all other destinations have settled.
    if (_requestedSeats.length == 1) _requestedSeats.remove(localSeat);
    final lostTarget =
        pendingSeat != null && !_canFinishSeatChoice(pendingSeat);
    if (changedRole || changedRun || lostTarget) _seatRevision++;
    if (changedRun || lostTarget || changedRole && !acknowledged) {
      _cancelSeatRequest();
    } else if (_unrestrictedSeatAttempt case final seat?
        when !_seatAvailable(seat)) {
      _unrestrictedSeatAttempt = null;
    }
  }
}
