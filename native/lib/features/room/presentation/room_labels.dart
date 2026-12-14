import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';

extension RoomProblemLabel on RoomProblem {
  String label(LauncherStrings strings) => switch (this) {
    RoomProblem.timeout => strings.roomRequestTimeout,
    RoomProblem.disconnected => strings.roomConnectionError,
    RoomProblem.unavailableGame => strings.roomGameMissing,
    RoomProblem.movementRequired => strings.roomMovementRequired,
    RoomProblem.webRtcRequired => strings.roomWebRtcRequired,
    RoomProblem.rejected => strings.roomRejected,
    RoomProblem.expired => strings.roomExpired,
    RoomProblem.unavailable => strings.roomGone,
    RoomProblem.replaced => strings.roomReplaced,
    RoomProblem.conflictingMembership => strings.roomConflict,
    RoomProblem.removed => strings.roomRemoved,
    RoomProblem.roomLimit => strings.roomRoomLimit,
    RoomProblem.connectionLimit => strings.roomConnectionLimit,
  };
}
