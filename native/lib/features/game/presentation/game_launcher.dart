import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:touhouonline/features/game/data/native_game_session.dart';
import 'package:touhouonline/features/game/domain/game_launch_status.dart';
import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';

import 'package:touhouonline/features/library/presentation/game_play_history.dart';
import 'package:touhouonline/features/game/data/game_file_archive.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/features/game/data/gamepad_preferences.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

export 'package:touhouonline/features/game/domain/game_launch_status.dart';

abstract interface class GameLauncher {
  Future<GameLaunchStatus> launch(
    Game game, {
    required bool multiplayer,
    required GamePreferences preferences,
    required Map<String, String> keyboardAliases,
    required PadMappings gamepadMappings,
    required LocalDuelPreferences? localDuel,
    required TouchConfiguration touch,
    required String? dataPath,
    required String? userDataPath,
    required String? replayPath,
    Map<String, Object>? roomStart,
    GameVolumeSession? volumeSession,
    VoidCallback? onFirstFrame,
  });
}

class GameLaunchService {
  const GameLaunchService(
    this.runtime,
    this.preferences,
    this.resources,
    this.files, {
    this.history,
  });

  final GameLauncher runtime;
  final GamePreferenceStore preferences;
  final GameResources resources;
  final GameUserFiles files;
  final GamePlayHistory? history;

  Future<NativeRoomBuild?> roomBuild(Game game) async {
    final runner = runtime;
    if (runner is! NativeGameRuntime) return null;
    if (await resources.installedGame(game) == null) {
      debugPrint('Room generation unavailable for ${game.id} | missing DATA');
      return null;
    }
    return runner.roomBuild(game);
  }

  Future<bool> _canImport(Game game, bool multiplayer) async {
    final runner = runtime;
    if (runner is! NativeGameRuntime || !runner._isDesktop) {
      return game.settings.runtime(multiplayer) != null;
    }
    final session = runner.desktop ?? DesktopGameSession();
    return await session.installed(game, multiplayer: multiplayer) != null;
  }

  Future<T> withArchivedReplay<T>(
    Game game,
    String name,
    Uint8List bytes,
    Future<T> Function(File, Future<bool> Function()) use,
  ) async {
    final options = await preferences.load(game, multiplayer: true);
    final workspace = files.workspace(
      game,
      multiplayer: true,
      language: options.values['language'] as String,
    );
    if (workspace == null) {
      throw const GameFileError(GameFileIssue.replayUnsupported);
    }
    return workspace.withArchivedReplay(name, bytes, use);
  }

  Future<GameLaunchStatus?> start(
    Game game, {
    required bool multiplayer,
    required bool Function() isActive,
    VoidCallback? onFirstFrame,
    File? replayFile,
    Future<bool> Function()? requestData,
    Map<String, Object>? roomStart,
    Future<TouchOptions?> Function(TouchOptions)? prepareTouch,
  }) async {
    final runner = runtime;
    if (runner is NativeGameRuntime &&
        !runner._canLaunch(game, multiplayer, replayFile != null)) {
      return isActive() ? GameLaunchStatus.nativeRuntimeUnavailable : null;
    }
    final options = await preferences.load(game, multiplayer: multiplayer);
    final workspace = files.workspace(
      game,
      multiplayer: multiplayer,
      language: options.values['language'] as String,
    );
    if (!isActive()) return null;
    var data = await resources.installedGame(game);
    if (!isActive()) return null;
    if (data == null &&
        game.data != null &&
        requestData != null &&
        await _canImport(game, multiplayer)) {
      if (!isActive() || !await requestData() || !isActive()) return null;
      data = await resources.installedGame(game);
      if (data == null || !isActive()) return null;
    }
    final userData = await workspace?.directory();
    if (!isActive()) return null;
    final keyboard = await preferences.keyboard.load(game);
    final gamepad = await preferences.gamepad.load(game.id);
    final localDuel = game.id == 'th09' && !multiplayer
        ? await preferences.localDuel.load()
        : null;
    var touch = await preferences.touch.load(game.id);
    if (!isActive()) return null;
    if (prepareTouch != null) {
      final prepared = await prepareTouch(touch.options);
      if (prepared == null || !isActive()) return null;
      touch = touch.withOptions(prepared);
    }
    final status = await runtime.launch(
      game,
      multiplayer: multiplayer,
      preferences: options.forLaunch(
        externalMidiEnabled: preferences.midi.enabled,
      ),
      keyboardAliases: keyboard.active.aliases,
      gamepadMappings: gamepad,
      localDuel: localDuel,
      touch: touch,
      dataPath: data?.path,
      userDataPath: userData?.path,
      replayPath: replayFile?.path,
      roomStart: roomStart,
      onFirstFrame: onFirstFrame,
      volumeSession: preferences.volumeSession(
        game,
        multiplayer: multiplayer,
        global: options.useGlobalSettings,
      ),
    );
    if (status == GameLaunchStatus.started &&
        !multiplayer &&
        replayFile == null) {
      await history?.record(game.id);
    }
    return status;
  }
}

class NativeGameRuntime implements GameLauncher {
  const NativeGameRuntime({this.locale, this.desktop});
  final String Function()? locale;
  final DesktopGameSession? desktop;

  bool get _isDesktop =>
      (defaultTargetPlatform == TargetPlatform.windows && Platform.isWindows) ||
      (defaultTargetPlatform == TargetPlatform.linux && Platform.isLinux);

  Future<NativeRoomBuild?> roomBuild(Game game) async {
    if (_isDesktop) {
      return (desktop ?? DesktopGameSession()).roomBuild(game);
    }
    if (defaultTargetPlatform != TargetPlatform.android ||
        game.settings.runtime(true) == null) {
      return null;
    }
    final generation = await NativeGameSession().roomGeneration(game.id);
    return generation == null ? null : (generation: generation, webRtc: null);
  }

  // A verified desktop receipt can supply an ordinary entry without a
  // launcher profile. File playback still needs an enabled replay profile.
  bool _canLaunch(Game game, bool multiplayer, bool replay) =>
      _isDesktop && !replay ||
      game.settings.runtime(multiplayer, replay: replay) != null;

  @override
  Future<GameLaunchStatus> launch(
    Game game, {
    required bool multiplayer,
    required GamePreferences preferences,
    required Map<String, String> keyboardAliases,
    required PadMappings gamepadMappings,
    required LocalDuelPreferences? localDuel,
    required TouchConfiguration touch,
    required String? dataPath,
    required String? userDataPath,
    required String? replayPath,
    Map<String, Object>? roomStart,
    GameVolumeSession? volumeSession,
    VoidCallback? onFirstFrame,
  }) async {
    if (!_canLaunch(game, multiplayer, replayPath != null) ||
        dataPath == null ||
        userDataPath == null ||
        (roomStart != null && (!multiplayer || replayPath != null)) ||
        (multiplayer && roomStart == null && replayPath == null)) {
      return GameLaunchStatus.nativeRuntimeUnavailable;
    }
    final language =
        locale?.call() ?? PlatformDispatcher.instance.locale.toLanguageTag();
    final keyboard = nativeKeyboardBindings(keyboardAliases, localDuel);
    final pads = nativeGamepadBindings(gamepadMappings, localDuel);
    final flags = game.settings.runtime(multiplayer)?.flags;
    final disks = flags?.contains('pc98Disks') == true;
    final nativeResources =
        disks || flags?.contains('resourceComponents') == true
        ? await GameResources.nativeMounts(
            File(dataPath),
            preferences.values['language'] as String,
            disks: disks,
          )
        : null;
    if (_isDesktop) {
      return (desktop ?? DesktopGameSession()).launch(
        game: game,
        touch: touch,
        resources: nativeResources,
        keyboard: keyboard,
        gamepads: pads,
        multiplayer: multiplayer,
        preferences: preferences.values,
        useGlobalSettings: preferences.useGlobalSettings,
        volumeSession: volumeSession,
        onFirstFrame: onFirstFrame,
        locale: language,
        replayPath: replayPath,
        roomStart: roomStart,
        dataPath: dataPath,
        userDataPath: userDataPath,
      );
    }
    if (defaultTargetPlatform != TargetPlatform.android) {
      return GameLaunchStatus.nativeRuntimeUnavailable;
    }
    return NativeGameSession().launch(
      game: game.id,
      multiplayer: multiplayer,
      useGlobalSettings: preferences.useGlobalSettings,
      volumeSession: volumeSession,
      onFirstFrame: onFirstFrame,
      dataPath: dataPath,
      userDataPath: userDataPath,
      languageScoped: game.files?.languageScoped == true,
      replayPath: replayPath,
      roomStart: roomStart,
      contentPath: nativeResources?.content,
      musicPath: nativeResources?.music,
      languagePath: nativeResources?.language,
      preferences: preferences.values,
      keyboard: keyboard,
      gamepads: pads,
      touch: touch,
      locale: language,
      density: PlatformDispatcher.instance.implicitView?.devicePixelRatio ?? 1,
    );
  }
}
