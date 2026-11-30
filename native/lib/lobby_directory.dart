import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'catalog.dart';
import 'features/lobby/data/lobby_socket.dart';
import 'features/lobby/domain/lobby_models.dart';
import 'features/lobby/domain/lobby_repository.dart';
import 'features/lobby/presentation/lobby_controller.dart';
import 'features/lobby/presentation/lobby_state.dart';
import 'network_diagnostics.dart';
import 'shared/domain/room_common.dart';

export 'features/lobby/domain/lobby_models.dart';
export 'features/lobby/domain/lobby_repository.dart';
export 'features/lobby/presentation/lobby_controller.dart';
export 'features/lobby/presentation/lobby_labels.dart';
export 'features/lobby/presentation/lobby_selection.dart';
export 'features/lobby/presentation/lobby_state.dart';
export 'shared/domain/room_common.dart';
export 'shared/ui/room_movement_label.dart';

/// Public entry point for the room directory. Pages and tests keep using this
/// class; state and behavior live in [LobbyController].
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
  final SharedPreferencesAsync? preferences;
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
