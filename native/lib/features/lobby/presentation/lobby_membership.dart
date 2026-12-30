part of 'lobby_controller.dart';

typedef _PendingDeparture = ({
  LobbyMembership seat,
  LobbyMembership? previous,
  Timer deadline,
});

bool _sameRoom(LobbyMembership? listed, LobbyMembership seat) =>
    listed != null &&
    listed.token != null &&
    listed.product == seat.product &&
    listed.code == seat.code;

extension LobbyMembershipRecovery on LobbyController {
  /// Room and directory messages use separate sockets. The first directory
  /// binding can arrive after the player has already left the room page.
  void releaseDisconnectedSeat(
    RoomRelay relay,
    LobbyMembership seat, {
    LobbyMembership? previous,
  }) {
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
    // The previous personal binding is evidence of a title switch only.
    // Never send it in a release request.
    if (previous != null &&
        (previous.code != seat.code ||
            previous.product == seat.product ||
            previous.token == token ||
            !memberIdFormat.hasMatch(previous.token ?? ''))) {
      previous = null;
    }
    if (listed != null && listed != previous && !_sameRoom(listed, seat)) {
      return;
    }
    _pendingDeparture = (
      seat: seat,
      previous: previous,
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
      if (membership == pending.seat && canReleaseMembership) {
        unawaited(releaseMembership());
      } else if (!canReleaseMembership ||
          pending.previous == null ||
          (membership != pending.previous &&
              !_sameRoom(membership, pending.seat))) {
        cancelPendingDeparture();
      }
      // During a confirmed switch, directory publications can still carry
      // the exact old binding or a reservation for the new title. Neither
      // can release a seat or extend the original deadline.
    }
    return previous != (membership, supported);
  }
}
