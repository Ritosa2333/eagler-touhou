import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:touhouonline/features/game/data/native_game_session.dart';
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

enum GameLaunchStatus { started, nativeRuntimeUnavailable }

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
    Future<void> Function(Map<String, Object>)? onPreferencesChanged,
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
    if (await resources.installed(game.data) == null) {
      debugPrint('Room generation unavailable for ${game.id} | missing DATA');
      return null;
    }
    return runner.roomBuild(game);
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
    File? replayFile,
    Future<bool> Function()? requestData,
    Map<String, Object>? roomStart,
    Future<TouchOptions?> Function(TouchOptions)? prepareTouch,
  }) async {
    final options = await preferences.load(game, multiplayer: multiplayer);
    final workspace = files.workspace(
      game,
      multiplayer: multiplayer,
      language: options.values['language'] as String,
    );
    if (!isActive()) return null;
    var data = await resources.installed(game.data);
    if (!isActive()) return null;
    if (data == null &&
        game.data != null &&
        game.settings.runtime(multiplayer) != null &&
        requestData != null) {
      if (!await requestData() || !isActive()) return null;
      data = await resources.installed(game.data);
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
    final volumeBaseline = <String, Object?>{
      GamePreferences.scopeKey: options.useGlobalSettings,
      for (final key in GamePreferences.volumes) key: options.values[key],
    };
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
      onPreferencesChanged: (values) => preferences.applyVolumes(
        game,
        values,
        volumeBaseline,
        multiplayer: multiplayer,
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
    if (defaultTargetPlatform != TargetPlatform.android) {
      return null;
    }
    final generation = await NativeGameSession().roomGeneration(game.id);
    return generation == null ? null : (generation: generation, webRtc: null);
  }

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
    Future<void> Function(Map<String, Object>)? onPreferencesChanged,
  }) async {
    final profile = game.settings.runtime(multiplayer);
    if (profile == null ||
        dataPath == null ||
        dataPath.trim().isEmpty ||
        userDataPath == null ||
        userDataPath.trim().isEmpty ||
        (replayPath != null && replayPath.trim().isEmpty) ||
        (roomStart != null && (!multiplayer || replayPath != null)) ||
        (multiplayer && roomStart == null && replayPath == null)) {
      return GameLaunchStatus.nativeRuntimeUnavailable;
    }
    final language =
        locale?.call() ?? PlatformDispatcher.instance.locale.toLanguageTag();
    final keyboard = nativeKeyboardBindings(keyboardAliases, localDuel);
    final pads = nativeGamepadBindings(gamepadMappings, localDuel);
    final nativeResources = !profile.flags.contains('resourceComponents')
        ? null
        : await GameResources.nativeMounts(
            File(dataPath),
            preferences.values['language'] as String,
          );
    if (_isDesktop) {
      final started = await (desktop ?? DesktopGameSession()).launch(
        game: game,
        touch: touch,
        resources: nativeResources,
        keyboard: keyboard,
        gamepads: pads,
        multiplayer: multiplayer,
        preferences: preferences.values,
        useGlobalSettings: preferences.useGlobalSettings,
        onPreferencesChanged: onPreferencesChanged,
        locale: language,
        replayPath: replayPath,
        roomStart: roomStart,
        dataPath: dataPath,
        userDataPath: userDataPath,
      );
      return started
          ? GameLaunchStatus.started
          : GameLaunchStatus.nativeRuntimeUnavailable;
    }
    if (defaultTargetPlatform != TargetPlatform.android) {
      return GameLaunchStatus.nativeRuntimeUnavailable;
    }
    final started = await NativeGameSession().launch(
      game: game.id,
      multiplayer: multiplayer,
      useGlobalSettings: preferences.useGlobalSettings,
      onPreferencesChanged: onPreferencesChanged,
      dataPath: dataPath,
      userDataPath: userDataPath,
      replayPath: replayPath,
      roomStart: roomStart,
      musicPath: nativeResources?.music,
      languagePath: nativeResources?.language,
      preferences: preferences.values,
      keyboard: keyboard,
      gamepads: pads,
      touch: touch,
      locale: language,
      density: PlatformDispatcher.instance.implicitView?.devicePixelRatio ?? 1,
    );
    return started
        ? GameLaunchStatus.started
        : GameLaunchStatus.nativeRuntimeUnavailable;
  }
}
