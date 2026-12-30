import 'package:flutter/foundation.dart';

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/room/presentation/room_chat.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/features/room/data/room_socket.dart';
import 'package:touhouonline/features/room/domain/room_models.dart';
import 'package:touhouonline/features/room/domain/room_repository.dart';
import 'package:touhouonline/features/room/presentation/room_controller.dart';
import 'package:touhouonline/features/room/presentation/room_state.dart';

/// ChangeNotifier adapter over one room connection for widgets and tests that listen
/// to a single object; state and behavior live in [RoomController].
class RoomSession extends ChangeNotifier {
  RoomSession({
    required RoomRelay relay,
    required RoomRequest request,
    Future<String?> Function(String challenge)? identityTicket,
    void Function(String)? onPhrase,
    VoidCallback? onMovementRestricted,
    required RoomInputLoader readInput,
    Future<int?> Function(Game)? readLoadout,
    Future<NativeRoomBuild?> Function(Game)? readRoomBuild,
    RoomRepository? repository,
  }) : controller = RoomController(
         relay: relay,
         request: request,
         repository: repository ?? SocketRoomRepository(),
         identityTicket: identityTicket,
         onPhrase: onPhrase,
         onMovementRestricted: onMovementRestricted,
         readInput: readInput,
         readLoadout: readLoadout,
         readRoomBuild: readRoomBuild,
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
  int get seatRevision => controller.seatRevision;
  DisconnectedSeat? get disconnectedSeat => controller.disconnectedSeat;
  bool get watching => controller.watching;
  bool get ownsRoom => controller.ownsRoom;
  bool get restrictsMovement => controller.restrictsMovement;
  bool get restrictsLocalMovement => controller.restrictsLocalMovement;
  int get loadout => controller.loadout;
  bool get loadoutPending => controller.loadoutPending;
  bool get showLoadout => controller.showLoadout;
  bool get canChangeLoadout => controller.canChangeLoadout;
  bool setLoadout(int index) => controller.setLoadout(index);
  bool get canChooseStartupRoute => controller.canChooseStartupRoute;
  void setStartupRoute(String route) => controller.setStartupRoute(route);
  bool get canStart => controller.canStart;

  bool actOnPreparedSeat() => controller.actOnPreparedSeat();
  bool checkNativeBuild(NativeRoomBuild build) =>
      controller.checkNativeBuild(build);
  Future<void> prepareNativeGame(NativeRoomBuild build) =>
      controller.prepareNativeGame(build);
  Map<String, Object>? nativeGameStart(String generation) =>
      controller.nativeGameStart(generation);
  void gameReturned(int serial, {bool launchFailed = false}) =>
      controller.gameReturned(serial, launchFailed: launchFailed);
  void bindNativeGame(int serial) => controller.bindNativeGame(serial);
  void unbindNativeGame(
    int serial, {
    required bool returned,
    bool launchFailed = false,
  }) => controller.unbindNativeGame(
    serial,
    returned: returned,
    launchFailed: launchFailed,
  );

  void start() => controller.start();
  void reconnect() => controller.reconnect();
  void refreshIdentity() => controller.refreshIdentity();

  RoomParticipant? participant(String client) => controller.participant(client);

  Future<void> takeSeat(int index) => controller.takeSeat(index);
  Future<void> refreshMovement() => controller.refreshMovement();
  void standUp() => controller.standUp();
  void followInvite(RoomRequest request) => controller.followInvite(request);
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
