import 'dart:convert';

import 'package:flutter/services.dart';

/// Local game-host connection. Room WebSocket rules belong to the room session.
class NativeRoomPort {
  static const _channel = MethodChannel('touhouonline/native-game-room');
  static NativeRoomPort? _owner;
  static void Function(Map<String, dynamic>)? _receive;
  static Future<bool> Function(String)? desktopSend;

  static void receiveFrame(String payload) {
    try {
      final frame = jsonDecode(payload);
      if (frame is Map<String, dynamic>) _receive?.call(frame);
    } on FormatException {
      return;
    }
  }

  void observe(void Function(Map<String, dynamic>)? receive) {
    // Independent rooms can both be running serial 1. An old controller
    // finishing disposal must not detach the new controller's channel.
    if (receive == null && _owner != this) return;
    _owner = receive == null ? null : this;
    _receive = receive;
    _channel.setMethodCallHandler(
      receive == null
          ? null
          : (call) async {
              if (!identical(_receive, receive)) return;
              final payload = call.arguments;
              if (call.method != 'frame' || payload is! String) return;
              receiveFrame(payload);
            },
    );
  }

  Future<bool> send(Map<String, Object> frame) async {
    if (_owner != this) return false;
    final payload = jsonEncode(frame);
    if (desktopSend case final send?) return send(payload);
    try {
      return await _channel.invokeMethod<bool>('frame', payload) == true;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      return false;
    }
  }
}
