import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter/services.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';
import 'package:touhouonline/shared/domain/game.dart';

// Some Windows D3D11 drivers fail during startup with long slash-separated
// command lines. Keep manifest paths portable and convert only at launch.
String _nativePath(String path) =>
    Platform.isWindows ? path.replaceAll('/', Platform.pathSeparator) : path;

class DesktopGameSession {
  DesktopGameSession({Directory? root})
    : root = root ?? File(Platform.resolvedExecutable).parent;

  final Directory root;
  static bool _running = false;
  static const _roomFramePrefix = 'EAGLER_ROOM ';

  Future<File?> _entry(NativeLaunchProfile? profile) async {
    if (profile == null) return null;
    final folder = Directory('${root.path}/native-runtime/${profile.product}');
    final path = 'bin/${profile.target}${Platform.isWindows ? '.exe' : ''}';
    final entry = File(_nativePath('${folder.path}/$path'));
    if (!await entry.exists()) return null;
    // Room packages also carry the identity produced by CMake at install time.
    final build = File('${folder.path}/native-build.json');
    if (await build.exists()) {
      try {
        final identity = jsonDecode(await build.readAsString());
        if (identity is! Map ||
            identity['schema'] != 'eagler-touhou/native-build/1' ||
            identity['product'] != profile.product ||
            identity['entry'] != path ||
            identity['bytes'] != await entry.length()) {
          return null;
        }
      } on FormatException {
        return null;
      } on FileSystemException {
        return null;
      }
    }
    return entry;
  }

  Future<String?> roomGeneration(Game game) async {
    final entry = await _entry(game.settings.runtime(true));
    if (entry == null) return null;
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

  // Read only after a child has stopped, or before starting its replacement.
  // The game publishes by rename so a crash cannot expose half a record.
  @visibleForTesting
  static Future<Map<String, int>> recoverVolumes(
    File receipt,
    Map<String, int> baseline,
    bool global,
    Future<void> Function(Map<String, Object>) save,
  ) async {
    if (!await receipt.exists()) return baseline;
    Object? data;
    if (await receipt.length() <= 128) {
      try {
        data = jsonDecode(utf8.decode(await receipt.readAsBytes()));
      } on FormatException {
        // Discard an invalid record. A failed preference save stays retryable.
      }
    }
    final changes = <String, int>{};
    if (data is Map && data['global'] == (global ? 1 : 0)) {
      for (final key in ['bgmVolume', 'sfxVolume']) {
        final initial = data[key == 'bgmVolume' ? 'initial' : 'initialSfx'];
        final value = data[key];
        if (initial == baseline[key] &&
            value is int &&
            value >= 0 &&
            value <= 100 &&
            value != initial) {
          changes[key] = value;
        }
      }
    }
    if (changes.isNotEmpty) await save(changes);
    await receipt.delete();
    return {...baseline, ...changes};
  }

  Future<bool> launch({
    required Game game,
    required bool multiplayer,
    required String dataPath,
    required String userDataPath,
    required Map<String, Object> preferences,
    required String locale,
    required String keyboard,
    required List<String> gamepads,
    bool useGlobalSettings = true,
    Future<void> Function(Map<String, Object>)? onPreferencesChanged,
    String? replayPath,
    Map<String, Object>? roomStart,
  }) async {
    if (_running) {
      throw PlatformException(code: 'game_busy');
    }
    _running = true;
    try {
      final profile = game.settings.runtime(multiplayer);
      if (profile == null) return false;
      final entry = await _entry(profile);
      if (entry == null) return false;
      final launch = roomStart == null ? '' : jsonEncode(roomStart);
      if (utf8.encode(launch).length > 32 * 1024) {
        throw PlatformException(code: 'invalid_launch');
      }
      final saves = await Directory(userDataPath).create(recursive: true);
      final receipt = File('${saves.path}/.eagler-volume.json');
      var volumes = {
        for (final key in ['bgmVolume', 'sfxVolume'])
          key: preferences[key] as int? ?? 100,
      };
      if (onPreferencesChanged != null) {
        volumes = await recoverVolumes(
          receipt,
          volumes,
          useGlobalSettings,
          onPreferencesChanged,
        );
      }
      final process = await Process.start(
        entry.path,
        desktopGameArguments(
          profile,
          preferences,
          locale: locale,
          archive: dataPath,
          save: saves.path,
          content: entry.parent.path,
          replay: replayPath,
          room: roomStart != null,
        ),
        workingDirectory: _nativePath(saves.path),
        environment: {
          'EAGLER_BGM_VOLUME': '${volumes['bgmVolume']}',
          if (onPreferencesChanged != null)
            'EAGLER_VOLUME_GLOBAL': useGlobalSettings ? '1' : '0',
          'EAGLER_SFX_VOLUME': '${volumes['sfxVolume']}',
          'EAGLER_KEYBOARD': keyboard,
          for (final (seat, binding) in gamepads.indexed)
            'EAGLER_PAD_$seat': binding.isEmpty ? 'none' : binding,
          if (Platform.isWindows) ...{
            'SDL_EGL_LIBRARY': _nativePath('${entry.parent.path}/libEGL.dll'),
            'SDL_OPENGL_ES_LIBRARY': _nativePath(
              '${entry.parent.path}/libGLESv2.dll',
            ),
          },
        },
      );
      Future<void> collectVolumes() async {
        if (onPreferencesChanged != null) {
          await recoverVolumes(
            receipt,
            volumes,
            useGlobalSettings,
            onPreferencesChanged,
          );
        }
      }

      if (roomStart == null) {
        final output = process.stdout.drain<void>();
        final errors = process.stderr.drain<void>();
        await process.stdin.close();
        final code = await process.exitCode;
        await Future.wait([output, errors]);
        await collectVolumes();
        if (code != 0) {
          throw PlatformException(code: 'game_failed', details: code);
        }
        return true;
      }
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
      await collectVolumes();
      if (code != 0) {
        throw PlatformException(code: 'game_failed', details: code);
      }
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

List<String> desktopGameArguments(
  NativeLaunchProfile profile,
  Map<String, Object> settings, {
  required String locale,
  required String archive,
  required String save,
  required String content,
  required String? replay,
  required bool room,
}) {
  final has = profile.flags.contains;
  return [
    '--archive',
    _nativePath(archive),
    '--save',
    _nativePath(save),
    '--content',
    _nativePath(content),
    if (settings['music'] == 'none') '--no-music',
    if (has('oggFull') && settings['music'] == 'ogg-full') '--ogg-full',
    if (has('hitbox') && settings['alwaysHitbox'] == true) '--always-hitbox',
    if (has('limit60') && settings['frameLimit60Enabled'] != false)
      '--limit-presentation-to-60',
    if (has('vsync') && settings['vsyncEnabled'] == false) '--no-vsync',
    if (has('practice')) ...[
      if (settings['thpracEnabled'] == false) '--no-thprac',
      '--thprac-locale',
      locale.startsWith('ja')
          ? 'ja'
          : locale.startsWith('en')
          ? 'en'
          : 'chs',
    ],
    if (replay != null) ...[
      '--replay',
      _nativePath(replay),
      if (profile.replayTiming == 'uncapped') '--paced',
    ],
    if (room) '--launcher-room',
  ];
}
