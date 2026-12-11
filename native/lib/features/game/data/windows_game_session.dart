import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';

class WindowsGameSession {
  static bool _running = false;
  static const _roomFramePrefix = 'EAGLER_ROOM ';

  File? _entry(String game) {
    final executable = switch (game) {
      'th09' => 'th09.exe',
      'th10' => 'th10-mp.exe',
      _ => null,
    };
    if (executable == null) return null;
    final root = File(Platform.resolvedExecutable).parent.path;
    return File('$root/native-runtime/${game}mp/bin/$executable');
  }

  Future<String?> roomGeneration(String game) async {
    final entry = _entry(game);
    if (entry == null || !await entry.exists()) return null;
    try {
      final process = await Process.start(entry.path, ['--room-generation']);
      final output = process.stdout
          .transform(const Utf8Decoder(allowMalformed: true))
          .join();
      unawaited(process.stderr.drain<void>());
      final code = await process.exitCode.timeout(
        const Duration(seconds: 5),
        onTimeout: () {
          process.kill();
          return -1;
        },
      );
      final generation = (await output).trim();
      return code == 0 && RegExp(r'^[0-9a-f]{64}$').hasMatch(generation)
          ? generation
          : null;
    } on ProcessException {
      return null;
    }
  }

  Future<bool> launch({
    required String game,
    required String dataPath,
    required String userDataPath,
    required Map<String, Object> roomStart,
  }) async {
    if (_running) {
      throw PlatformException(code: 'game_busy');
    }
    _running = true;
    try {
      final entry = _entry(game);
      if (entry == null || !await entry.exists()) return false;
      final launch = jsonEncode(roomStart);
      if (utf8.encode(launch).length > 32 * 1024) {
        throw PlatformException(code: 'invalid_launch');
      }
      final saves = await Directory(userDataPath).create(recursive: true);
      final process = await Process.start(
        entry.path,
        [
          '--archive',
          dataPath,
          '--save',
          saves.path,
          '--content',
          entry.parent.path,
          '--no-music',
          '--launcher-room',
        ],
        workingDirectory: saves.path,
        environment: {
          'SDL_EGL_LIBRARY': '${entry.parent.path}/libEGL.dll',
          'SDL_OPENGL_ES_LIBRARY': '${entry.parent.path}/libGLESv2.dll',
        },
      );
      var exited = false;
      final exit = process.exitCode.then((code) {
        exited = true;
        return code;
      });
      final inputEnded = process.stdin.done.then<void>(
        (_) {},
        onError: (Object _) {},
      );
      process.stdin.writeln(launch);
      var sending = process.stdin.flush();
      unawaited(
        sending.onError((Object _, StackTrace _) {
          process.kill();
        }),
      );
      NativeRoomPort.desktopSend = (payload) {
        if (exited || utf8.encode(payload).length >= 128 * 1024) {
          return Future.value(false);
        }
        final sent = sending
            .then((_) async {
              if (exited) return false;
              process.stdin.writeln(payload);
              await process.stdin.flush();
              return !exited;
            })
            .onError((Object _, StackTrace _) => false);
        sending = sent.then<void>((_) {});
        return sent;
      };
      final read = process.stdout
          .transform(const Utf8Decoder(allowMalformed: true))
          .transform(const LineSplitter())
          .forEach((line) {
            if (line.startsWith(_roomFramePrefix) &&
                line.length <= 128 * 1024) {
              NativeRoomPort.receiveFrame(
                line.substring(_roomFramePrefix.length),
              );
            }
          });
      final stderr = process.stderr.drain<void>();
      final code = await exit;
      unawaited(
        process.stdin.close().then<void>((_) {}, onError: (Object _) {}),
      );
      await Future.wait<void>([read, stderr, inputEnded]);
      if (code != 0) throw PlatformException(code: 'game_failed');
      return true;
    } on ProcessException catch (error) {
      throw PlatformException(
        code: 'game_launch_failed',
        message: error.message,
      );
    } finally {
      NativeRoomPort.desktopSend = null;
      _running = false;
    }
  }
}
