import 'package:flutter/foundation.dart';

import '../../../core/storage/key_value_store.dart';
import '../../../network_diagnostics.dart';
import '../../../shared/domain/game.dart';
import '../../../shared/domain/room_common.dart';
import '../data/lobby_socket.dart';
import '../domain/lobby_models.dart';
import '../domain/lobby_repository.dart';
import 'lobby_controller.dart';
import 'lobby_state.dart';

/// ChangeNotifier adapter over the room directory for widgets and tests that listen
/// to a single object; state and behavior live in [LobbyController].
class LobbyDirectory extends ChangeNotifier {
  LobbyDirectory(
    Iterable<Game> games, {
    Uri? origin,
    this.preferences,
    LobbyRepository? repository,
  }) : origin = origin ?? Uri.https('touhouonline.com') {
    controller = LobbyController(
      games,
      origin: this.origin,
      repository:
          repository ??
          SocketLobbyRepository(origin: this.origin, preferences: preferences),
    )..addListener(notifyListeners);
  }

  final Uri origin;
  final KeyValueStore? preferences;
  late final LobbyController controller;

  LobbyViewState get viewState => controller.state;
  LobbyConnection get connection => controller.connection;
  List<LobbyRoom> get rooms => controller.rooms;
  bool get refreshing => controller.refreshing;
  bool get globalRoomCodes => controller.globalRoomCodes;
  int get total => controller.total;
  String get publishedProduct => controller.publishedProduct;
  String? get occupiedRoomCode => controller.occupiedRoomCode;
  bool get canReleaseMembership => controller.canReleaseMembership;
  bool get supportsMembershipRelease => controller.supportsMembershipRelease;
  bool get releasingMembership => controller.releasingMembership;
  ValueNotifier<Set<String>> get availableGameIds =>
      controller.availableGameIds;
  LobbyFailure? get failure => controller.failure;

  NetworkDiagnostics diagnostics() => NetworkDiagnostics(
    endpoint: controller.relayEndpoint ?? roomRelay?.endpoint,
    origin: origin,
  );

  RoomRelay? get roomRelay => controller.roomRelay;

  void start() => controller.start();

  Future<LobbyReleaseResult> releaseMembership() =>
      controller.releaseMembership();

  void filterGame(String? gameId) => controller.filterGame(gameId);

  void refresh() => controller.refresh();

  @override
  void dispose() {
    controller
      ..removeListener(notifyListeners)
      ..dispose();
    super.dispose();
  }
}
