import 'package:touhouonline/features/room/domain/room_models.dart';

/// Where the local client sits in the room.
sealed class RoomRole {
  const RoomRole();

  static RoomRole of(RoomSnapshot? snapshot, String clientId) {
    if (snapshot == null) return const RoomUnseated();
    final seat = snapshot.seats.indexWhere((entry) => entry?.id == clientId);
    if (seat >= 0) return RoomSeated(seat);
    return snapshot.spectators.any((entry) => entry.id == clientId)
        ? const RoomSpectating()
        : const RoomUnseated();
  }
}

class RoomSeated extends RoomRole {
  const RoomSeated(this.seat);

  final int seat;
}

class RoomSpectating extends RoomRole {
  const RoomSpectating();
}

class RoomUnseated extends RoomRole {
  const RoomUnseated();
}

/// Connection lifecycle of a room session. Exactly one phase holds at a time.
///
/// Every phase carries the notice the player currently sees. A notice set by
/// the Relay or by a failed command stays until the next command or connection
/// attempt clears it.
sealed class RoomPhase {
  const RoomPhase();

  RoomSnapshot? get snapshot;
  RoomProblem? get notice;
  String? get serverDetail;
  bool get watchReady;
  RoomConnection get connection;

  RoomPhase withNotice(RoomProblem? notice, {String? serverDetail});
}

/// First attempt, before any room state arrived. [redirected] marks the
/// attempt that follows a room-product redirect.
class RoomConnecting extends RoomPhase {
  const RoomConnecting({
    this.redirected = false,
    this.notice,
    this.serverDetail,
  });

  final bool redirected;
  @override
  final RoomProblem? notice;
  @override
  final String? serverDetail;

  @override
  RoomSnapshot? get snapshot => null;
  @override
  bool get watchReady => false;
  @override
  RoomConnection get connection => RoomConnection.connecting;

  @override
  RoomPhase withNotice(RoomProblem? notice, {String? serverDetail}) =>
      RoomConnecting(
        redirected: redirected,
        notice: notice,
        serverDetail: serverDetail,
      );
}

/// The socket dropped or a new attempt is in flight. [snapshot] is the last
/// room state, if one was ever received; [problem] is the visible notice.
class RoomReconnecting extends RoomPhase {
  const RoomReconnecting({
    this.snapshot,
    required this.problem,
    this.serverDetail,
    this.watchReady = false,
  });

  @override
  final RoomSnapshot? snapshot;
  final RoomProblem? problem;
  @override
  final String? serverDetail;
  @override
  final bool watchReady;

  @override
  RoomProblem? get notice => problem;
  @override
  RoomConnection get connection => RoomConnection.reconnecting;

  @override
  RoomPhase withNotice(RoomProblem? notice, {String? serverDetail}) =>
      RoomReconnecting(
        snapshot: snapshot,
        problem: notice,
        serverDetail: serverDetail,
        watchReady: watchReady,
      );
}

/// Admitted and receiving room state.
class RoomLive extends RoomPhase {
  const RoomLive({
    required this.snapshot,
    required this.role,
    required this.watchReady,
    this.notice,
    this.serverDetail,
  });

  @override
  final RoomSnapshot snapshot;
  final RoomRole role;
  @override
  final bool watchReady;
  @override
  final RoomProblem? notice;
  @override
  final String? serverDetail;

  @override
  RoomConnection get connection => RoomConnection.connected;

  @override
  RoomPhase withNotice(RoomProblem? notice, {String? serverDetail}) => RoomLive(
    snapshot: snapshot,
    role: role,
    watchReady: watchReady,
    notice: notice,
    serverDetail: serverDetail,
  );
}

/// The Relay ended the session for good (removed, expired, replaced...).
class RoomClosed extends RoomPhase {
  const RoomClosed({
    required this.problem,
    this.lastSnapshot,
    this.watchReady = false,
  });

  final RoomProblem problem;
  final RoomSnapshot? lastSnapshot;
  @override
  final bool watchReady;

  @override
  RoomSnapshot? get snapshot => lastSnapshot;
  @override
  RoomProblem get notice => problem;
  @override
  String? get serverDetail => null;
  @override
  RoomConnection get connection => RoomConnection.closed;

  @override
  RoomPhase withNotice(RoomProblem? notice, {String? serverDetail}) => this;
}
