import 'dart:async';

import 'package:touhouonline/features/lobby/domain/lobby_models.dart';

/// One open directory socket to a Relay.
abstract interface class LobbyChannel {
  /// Decoded directory frames. Errors and completion mean the socket dropped.
  Stream<Map<String, dynamic>> get frames;

  /// Asks the Relay for the room list of [product] (empty means all titles).
  /// Throws when the socket cannot send.
  void requestRefresh(String product);

  /// Asks the Relay to release the caller's membership. Throws when the socket
  /// cannot send.
  void requestRelease(String recoveryToken);

  Future<void> close();
}

abstract interface class LobbyRepository {
  /// Reads the published site manifest.
  Future<LobbyManifest> readManifest();

  /// The stable member identity for this installation.
  Future<String> member();

  /// Opens a directory socket. Throws [TimeoutException] when the Relay does
  /// not answer in time.
  Future<LobbyChannel> connect(Uri relay, {required String member});

  void close();
}
