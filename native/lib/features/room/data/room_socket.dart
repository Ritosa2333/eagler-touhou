import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:touhouonline/features/room/domain/room_repository.dart';

/// `dart:io` implementation of the room transport.
class SocketRoomRepository implements RoomRepository {
  final _http = HttpClient()..connectionTimeout = const Duration(seconds: 8);

  @override
  Future<RoomChannel> connect(Uri address, {required String origin}) async {
    final pending = WebSocket.connect(
      address.toString(),
      headers: {'Origin': origin},
      customClient: _http,
    );
    try {
      final socket = await pending.timeout(const Duration(seconds: 10));
      return _SocketRoomChannel(socket);
    } on TimeoutException {
      pending
          .then(
            (socket) =>
                socket.close(WebSocketStatus.normalClosure, 'leave room'),
          )
          .ignore();
      rethrow;
    }
  }

  @override
  void close() => _http.close(force: true);
}

class _SocketRoomChannel implements RoomChannel {
  _SocketRoomChannel(this._socket);

  final WebSocket _socket;

  @override
  late final Stream<Map<String, dynamic>> frames = _socket.expand(_decode);

  static Iterable<Map<String, dynamic>> _decode(dynamic event) {
    if (event is! String || event.length > 262144) return const [];
    try {
      final raw = jsonDecode(event);
      return raw is Map<String, dynamic> ? [raw] : const [];
    } on FormatException {
      return const [];
    }
  }

  @override
  bool get isOpen => _socket.readyState == WebSocket.open;

  @override
  int? get closeCode => _socket.closeCode;

  @override
  String? get closeReason => _socket.closeReason;

  @override
  void send(Map<String, Object> frame) => _socket.add(jsonEncode(frame));

  @override
  Future<void> close({bool leave = false}) => _socket.close(
    WebSocketStatus.normalClosure,
    leave ? 'leave room' : 'reconnect room',
  );
}
