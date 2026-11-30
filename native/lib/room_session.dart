import 'package:flutter/foundation.dart';

import 'catalog.dart';
import 'features/room/data/room_socket.dart';
import 'features/room/domain/room_models.dart';
import 'features/room/domain/room_repository.dart';
import 'features/room/presentation/room_controller.dart';
import 'features/room/presentation/room_state.dart';
import 'l10n/strings.dart';
import 'room_chat.dart';
import 'shared/domain/room_common.dart';

export 'features/room/domain/room_models.dart';
export 'features/room/domain/room_repository.dart';
export 'features/room/presentation/room_controller.dart';
export 'features/room/presentation/room_labels.dart';
export 'features/room/presentation/room_state.dart';
export 'shared/domain/room_common.dart';
export 'shared/ui/room_movement_label.dart';

/// Public entry point for one room connection. Pages and tests keep using this
/// class; state and behavior live in [RoomController].
class RoomSession extends ChangeNotifier {
  RoomSession({
    required RoomRelay relay,
    required RoomRequest request,
    Future<String?> Function(String challenge)? identityTicket,
    void Function(String)? onPhrase,
    VoidCallback? onMovementRestricted,
    required RoomInputLoader readInput,
    RoomRepository? repository,
  }) : controller = RoomController(
         relay: relay,
         request: request,
         repository: repository ?? SocketRoomRepository(),
         identityTicket: identityTicket,
         onPhrase: onPhrase,
         onMovementRestricted: onMovementRestricted,
         readInput: readInput,
       ) {
    controller.addListener(notifyListeners);
  }

  final RoomController controller;

  RoomChat get chat => controller.chat;
  Game get game => controller.game;
  RoomPhase get phase => controller.phase;
  RoomSnapshot? get snapshot => controller.snapshot;
  RoomConnection get connection => controller.connection;
  RoomProblem? get notice => controller.notice;
  bool get watchReady => controller.watchReady;

  String? statusText(LauncherStrings strings, String language) =>
      controller.statusText(strings, language);

  String get code => controller.code;
  bool get connected => controller.connected;
  int? get localSeat => controller.localSeat;
  bool get watching => controller.watching;
  bool get ownsRoom => controller.ownsRoom;
  bool get restrictsMovement => controller.restrictsMovement;
  bool get restrictsLocalMovement => controller.restrictsLocalMovement;

  void start() => controller.start();
  void reconnect() => controller.reconnect();
  void refreshIdentity() => controller.refreshIdentity();

  RoomParticipant? participant(String client) => controller.participant(client);

  Future<void> takeSeat(int index) => controller.takeSeat(index);
  Future<void> refreshMovement() => controller.refreshMovement();
  void standUp() => controller.standUp();
  void spectate() => controller.spectate();
  void stopSpectating() => controller.stopSpectating();

  void changeOptions(
    RoomOptions options, {
    Map<RoomRule, Object> rules = const {},
  }) => controller.changeOptions(options, rules: rules);

  void changeTiming(RoomTiming timing) => controller.changeTiming(timing);

  void manageSeat(int seat, String id, {required bool remove}) =>
      controller.manageSeat(seat, id, remove: remove);

  void removeSpectator(String id) => controller.removeSpectator(id);

  Future<void> leave() => controller.leave();

  @override
  void dispose() {
    controller
      ..removeListener(notifyListeners)
      ..dispose();
    super.dispose();
  }
}
