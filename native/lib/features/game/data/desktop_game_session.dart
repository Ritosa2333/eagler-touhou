import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart' show VoidCallback, debugPrint;
import 'package:flutter/services.dart';
import 'package:touhouonline/core/platform/native_room_port.dart';
import 'package:touhouonline/features/game/data/desktop_presentation.dart';
import 'package:touhouonline/features/game/data/desktop_runtime.dart';
import 'package:touhouonline/features/game/data/desktop_volume.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_volume_session.dart';
import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/domain/game_launch_status.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:uuid/uuid.dart';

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

  Future<DesktopRuntime?> installed(Game game, {required bool multiplayer}) =>
      DesktopRuntime.installed(root, game, multiplayer: multiplayer);

  Future<NativeRoomBuild?> roomBuild(Game game) async {
    final runtime = await installed(game, multiplayer: true);
    if (runtime == null || runtime.generation == null) {
      debugPrint(
        'Room generation unavailable for ${game.id} | missing or invalid runtime',
      );
      return null;
    }
    final entry = runtime.entry;
    final elapsed = Stopwatch()..start();
    Never fail(String reason, {int? code, String? error}) {
      final details = {
        'game': game.id,
        'reason': reason,
        'milliseconds': elapsed.elapsedMilliseconds,
        'exitCode': ?code,
        if (error != null && error.isNotEmpty) 'error': error.split('\n').first,
      };
      debugPrint('Room generation failed $details');
      throw PlatformException(code: 'room_generation_failed', details: details);
    }

    try {
      final process = await Process.start(entry.path, ['--room-generation']);
      const decoder = Utf8Decoder(allowMalformed: true);
      final output = StringBuffer();
      final errors = StringBuffer();
      final stdout = process.stdout.transform(decoder).listen(output.write);
      final stderr = process.stderr.transform(decoder).listen(errors.write);
      unawaited(process.stdin.close());
      // The probe can exit before a helper closes its inherited handles.
      // Its result is final only after both pipes have reached EOF.
      try {
        await Future.wait<void>([
          process.exitCode,
          stdout.asFuture<void>(),
          stderr.asFuture<void>(),
        ]).timeout(const Duration(seconds: 5));
      } on TimeoutException {
        process.kill();
        fail('timeout');
      } finally {
        await Future.wait([stdout.cancel(), stderr.cancel()]);
      }
      final code = await process.exitCode;
      final generation = output.toString().trim();
      final error = errors.toString().trim();
      if (code != 0) {
        fail(
          code == 1 && error.isNotEmpty ? 'verification' : 'runtime_exit',
          code: code,
          error: error,
        );
      }
      if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(generation)) {
        fail('invalid_output', error: error);
      }
      if (generation != runtime.generation) {
        fail('generation_mismatch');
      }
      return (generation: generation, webRtc: runtime.webRtc);
    } on ProcessException catch (error) {
      fail('start', code: error.errorCode, error: error.message);
    }
  }

  Future<GameLaunchStatus> launch({
    required Game game,
    required bool multiplayer,
    required String dataPath,
    required String userDataPath,
    required Map<String, Object> preferences,
    required String locale,
    required String keyboard,
    required List<String> gamepads,
    TouchConfiguration? touch,
    NativeGameResources? resources,
    bool useGlobalSettings = true,
    GameVolumeSession? volumeSession,
    VoidCallback? onFirstFrame,
    String? replayPath,
    Map<String, Object>? roomStart,
  }) async {
    if (_running) {
      throw PlatformException(code: 'game_busy');
    }
    _running = true;
    Directory? touchDirectory;
    try {
      final runtime = await installed(game, multiplayer: multiplayer);
      if (runtime == null) return GameLaunchStatus.nativeRuntimeUnavailable;
      final profile = runtime.profile;
      if (replayPath != null && !profile.supportsReplay) return false;
      if (roomStart != null) {
        if (!multiplayer || replayPath != null || runtime.generation == null) {
          return GameLaunchStatus.nativeRuntimeUnavailable;
        }
        final room = roomStart['room'];
        if (room is! Map || room['runtimeGeneration'] != runtime.generation) {
          return GameLaunchStatus.nativeRuntimeUnavailable;
        }
      }
      final entry = runtime.entry;
      final launch = roomStart == null ? null : jsonEncode(roomStart);
      if (launch != null && utf8.encode(launch).length > 32 * 1024) {
        throw PlatformException(code: 'invalid_launch');
      }
      final saves = await Directory(userDataPath).create(recursive: true);
      final receipt = File('${saves.path}/.eagler-volume.json');
      var volumes = {
        for (final key in ['bgmVolume', 'sfxVolume'])
          key: preferences[key] as int? ?? 100,
      };
      if (volumeSession != null) {
        volumes = await recoverVolumes(
          receipt,
          volumes,
          useGlobalSettings,
          volumeSession.prepare,
        );
      }
      File? touchConfig;
      if (profile.flags.contains('desktopTouch') &&
          touch != null &&
          preferences['touchEnabled'] == true) {
        touchDirectory = await Directory.systemTemp.createTemp('eagler-touch-');
        final fonts = '${root.path}/data/flutter_assets/assets/fonts';
        final language = locale.startsWith('ja') ? 'jp' : 'sc';
        touchConfig = File('${touchDirectory.path}/controls.json');
        await touchConfig.writeAsString(
          jsonEncode({
            ...touch.runtimeConfig(
              game: game.id,
              preferences: preferences,
              useGlobalSettings: useGlobalSettings,
              locale: locale,
              density: 1,
              fireEnabled: true,
            ),
            ...volumes,
            'fontPrefix': _nativePath('$fonts/touch-$language'),
          }),
        );
      }
      final presentation = !multiplayer && replayPath == null
          ? DesktopPresentation(
              volumeSession?.run ?? const Uuid().v4(),
              onFirstFrame,
            )
          : null;
      final process = await Process.start(
        entry.path,
        desktopGameArguments(
          profile,
          preferences,
          locale: locale,
          archive: dataPath,
          save: saves.path,
          languageScoped: game.files?.languageScoped == true,
          content: resources?.content ?? entry.parent.path,
          replay: replayPath,
          musicDirectory: resources?.music,
          languagePack: resources?.language == null
              ? null
              : '${resources!.language}/${game.id}',
          room: roomStart != null,
          touchConfig: touchConfig?.path,
        ),
        workingDirectory: _nativePath(saves.path),
        environment: {
          if (presentation != null) 'EAGLER_PRESENT_RUN': presentation.run,
          'EAGLER_BGM_VOLUME': '${volumes['bgmVolume']}',
          if (volumeSession != null) ...{
            'EAGLER_VOLUME_GLOBAL': useGlobalSettings ? '1' : '0',
            'EAGLER_VOLUME_RUN': volumeSession.run,
          },
          'EAGLER_SFX_VOLUME': '${volumes['sfxVolume']}',
          if (profile.flags.contains('pixelPerfect'))
            'EAGLER_PIXEL_PERFECT': preferences['pixelPerfectEnabled'] == true
                ? '1'
                : '0',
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
      final code = await _waitForGame(process, launch, presentation);
      if (volumeSession != null) {
        await recoverVolumes(
          receipt,
          volumes,
          useGlobalSettings,
          volumeSession.finish,
        );
      }
      if (code != 0) {
        throw PlatformException(code: 'game_failed', details: code);
      }
      if (presentation?.cancelled == true) {
        return GameLaunchStatus.cancelled;
      }
      return GameLaunchStatus.started;
    } on ProcessException catch (error) {
      throw PlatformException(
        code: 'game_launch_failed',
        message: error.message,
      );
    } finally {
      _running = false;
      if (touchDirectory != null) {
        try {
          await touchDirectory.delete(recursive: true);
        } on FileSystemException catch (error) {
          debugPrint('Cannot remove temporary touch config | $error');
        }
      }
    }
  }

  static Future<int> _waitForGame(
    Process process,
    String? launch,
    DesktopPresentation? presentation,
  ) async {
    void pipeError(Object error) => debugPrint('Game output failed | $error');
    final errors = process.stderr.listen(null, onError: pipeError);
    final output =
        presentation?.observe(process.stdout, pipeError) ??
        (launch == null
            ? process.stdout.listen(null, onError: pipeError)
            : process.stdout
                  .transform(const Utf8Decoder(allowMalformed: true))
                  .transform(const LineSplitter())
                  .listen((line) {
                    if (line.startsWith(_roomFramePrefix) &&
                        line.length <= 128 * 1024) {
                      NativeRoomPort.receiveFrame(
                        line.substring(_roomFramePrefix.length),
                      );
                    }
                  }, onError: pipeError));
    var exited = false;
    var sending = Future<void>.value();
    try {
      if (launch == null) {
        await process.stdin.close();
        final code = await process.exitCode;
        if (code == 0) await presentation?.drain();
        return code;
      }
      process.stdin.done.ignore();
      process.stdin.writeln(launch);
      sending = process.stdin.flush().then<void>(
        (_) {},
        onError: (Object _) {
          process.kill();
        },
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
      return await process.exitCode;
    } finally {
      exited = true;
      if (launch != null) NativeRoomPort.desktopSend = null;
      // Helpers can inherit both pipes and outlive the game. Stop receiving
      // room frames at the game's exit instead of waiting for their EOF.
      await Future.wait([output.cancel(), errors.cancel()]);
      if (launch != null) {
        await sending;
        await process.stdin.close().then<void>((_) {}, onError: (Object _) {});
      }
    }
  }
}

List<String> desktopGameArguments(
  NativeLaunchProfile profile,
  Map<String, Object> settings, {
  required String locale,
  required String archive,
  required String save,
  bool languageScoped = false,
  required String content,
  required String? replay,
  required bool room,
  String? touchConfig,
  String? languagePack,
  String? musicDirectory,
}) {
  final has = profile.flags.contains;
  // The workspace already points to the playable directory. The runtime
  // appends its language to --save, independently of the practice UI locale.
  final folder = Directory(save);
  final language = languageScoped
      ? folder.uri.pathSegments.where((part) => part.isNotEmpty).lastOrNull
      : null;
  if (languageScoped && language != 'chs' && language != 'jp') {
    throw ArgumentError.value(save, 'save', 'Expected a language folder');
  }
  return [
    '--archive',
    _nativePath(archive),
    '--save',
    _nativePath(language == null ? save : folder.parent.path),
    if (language != null) ...['--save-language', language],
    '--content',
    _nativePath(content),
    if (has('pc98Disks')) ...[
      '--language',
      settings['language'] == 'lang_zh-hans' ? 'zh-CN' : 'ja',
    ],
    if (languagePack != null) ...['--language-pack', _nativePath(languagePack)],
    if (musicDirectory != null && settings['music'] != 'none') ...[
      '--music-dir',
      _nativePath(musicDirectory),
    ],
    if (settings['music'] == 'none') '--no-music',
    if (has('renderScale')) ...[
      '--render-scale',
      settings['renderScale'] == 2 ? '2' : '1',
    ],
    if (has('highRefresh') && settings['frameLimit60Enabled'] == false)
      '--high-refresh',
    if (has('fullMusic') && settings['music'] == 'ogg-full') '--full-music',
    if (has('oggFull') && settings['music'] == 'ogg-full') '--ogg-full',
    if (has('hitbox') && settings['alwaysHitbox'] == true) '--always-hitbox',
    if (has('limit60') &&
        !has('highRefresh') &&
        settings['frameLimit60Enabled'] != false)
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
      has('replayFileName')
          ? File(replay).uri.pathSegments.last
          : _nativePath(replay),
      if (profile.replayTiming == 'uncapped') '--paced',
    ],
    if (touchConfig != null) ...['--touch-config', _nativePath(touchConfig)],
    if (room) '--launcher-room',
  ];
}
