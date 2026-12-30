part of 'lobby_controller.dart';

extension LobbyMembershipRecovery on LobbyController {
  /// Room and directory messages use separate sockets. The first directory
  /// binding can arrive after the player has already left the room page.
  void releaseDisconnectedSeat(RoomRelay relay, LobbyMembership seat) {
    cancelPendingDeparture();
    final current = roomRelay;
    final token = seat.token;
    if (current == null ||
        current.endpoint != relay.endpoint ||
        current.member != relay.member ||
        !_listing.supportsMembershipRelease ||
        releasingMembership ||
        token == null ||
        !memberIdFormat.hasMatch(token)) {
      return;
    }
    final listed = _listing.membership;
    if (listed == seat) {
      unawaited(releaseMembership());
      return;
    }
    // A title switch publishes a temporary binding before readmission.
    // Only the next snapshot on this connection can confirm the new one.
    if (listed != null &&
        (listed.code != seat.code ||
            listed.product != seat.product ||
            listed.token == null)) {
      return;
    }
    _pendingDeparture = (
      seat: seat,
      deadline: Timer(LobbyController._releaseLimit, cancelPendingDeparture),
    );
  }

  void cancelPendingDeparture() {
    _pendingDeparture?.deadline.cancel();
    _pendingDeparture = null;
  }

  bool _receiveMembership(Map<String, dynamic> directory) {
    final previous = (_listing.membership, _listing.supportsMembershipRelease);
    final active = directory['mine'];
    final membership = switch (active) {
      {'product': final String product, 'code': final String code}
          when multiplayerProductFormat.hasMatch(product) &&
              validRoomCode(code) =>
        (
          product: product,
          code: code,
          token: switch (active['recoveryToken']) {
            final String token when memberIdFormat.hasMatch(token) => token,
            _ => null,
          },
        ),
      _ => null,
    };
    final supported = directory['membershipRecovery'] == true;
    _listing = _listing.copyWith(
      membership: () => membership,
      supportsMembershipRelease: supported,
    );
    final requested = _releasingMembership;
    if (requested != null && membership != requested) {
      _finishRelease(
        membership == null
            ? LobbyReleaseResult.released
            : LobbyReleaseResult.changed,
      );
    }
    final pending = _pendingDeparture;
    if (pending != null) {
      cancelPendingDeparture();
      if (membership == pending.seat && canReleaseMembership) {
        unawaited(releaseMembership());
      }
    }
    return previous != (membership, supported);
  }
}
