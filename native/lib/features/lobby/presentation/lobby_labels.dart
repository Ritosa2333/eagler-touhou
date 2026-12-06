import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/lobby/domain/lobby_models.dart';

extension LobbyFailureLabel on LobbyFailure {
  String label(LauncherStrings strings) => switch (this) {
    LobbyFailure.loadFailed => strings.lobbyLoadFailed,
    LobbyFailure.unavailable => strings.lobbyOffline,
    LobbyFailure.disconnected => strings.lobbyDisconnected,
    LobbyFailure.timeout => strings.roomRequestTimeout,
  };
}

extension LobbyRoomFilterLabel on LobbyRoomFilter {
  String label(LauncherStrings strings) => switch (this) {
    LobbyRoomFilter.all => strings.allRooms,
    LobbyRoomFilter.open => strings.openRooms,
    LobbyRoomFilter.waiting => strings.waitingRooms,
    LobbyRoomFilter.spectate => strings.spectateRooms,
  };
}

extension LobbyRuleLabel on LobbyRule {
  String label(LauncherStrings strings) => switch (this) {
    LobbyRule.limitMovement => strings.roomLimitMovement,
    LobbyRule.challenge => strings.roomChallenge,
    LobbyRule.noFocus => strings.roomDisableFocus,
    LobbyRule.unrated => strings.roomUnrated,
  };
}
