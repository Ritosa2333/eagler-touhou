import 'dart:async';

/// One open room socket.
abstract interface class RoomChannel {
  /// Decoded room frames. A stream error or completion means the socket
  /// dropped; read [closeCode] and [closeReason] after completion.
  Stream<Map<String, dynamic>> get frames;

  bool get isOpen;
  int? get closeCode;
  String? get closeReason;

  /// Sends one frame. Throws when the socket cannot send.
  void send(Map<String, Object> frame);

  Future<void> close({bool leave = false});
}

abstract interface class RoomRepository {
  /// Opens a room socket to [address]. Throws [TimeoutException] when the
  /// Relay does not answer in time.
  Future<RoomChannel> connect(Uri address, {required String origin});

  /// Releases the transport client; open channels are closed separately.
  void close();
}
