import '../../l10n/strings.dart';
import '../domain/room_common.dart';

extension RoomMovementLabel on RoomMovement {
  String label(LauncherStrings strings) => switch (this) {
    RoomMovement.normal => strings.roomMovementNormal,
    RoomMovement.touch => strings.roomMovementTouch,
    RoomMovement.cheat => strings.roomMovementCheat,
  };
}
