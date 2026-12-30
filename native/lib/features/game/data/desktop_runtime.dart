import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/shared/domain/game.dart';

/// Check the selected entry before executing it, including for --room-generation.
/// Only prepared room packages have a generation. Their host verifies all
/// the remaining files and the compatibility declaration. Local installs may
/// carry just a CMake receipt, or neither document for older solo programs.
class DesktopRuntime {
  const DesktopRuntime._(
    this.entry,
    this.generation,
    this.webRtc,
    this.profile,
  );

  final NativeLaunchProfile profile;

  final File entry;
  final String? generation;
  final bool? webRtc;

  bool canLaunch(
    Map<String, Object>? roomStart,
    String? replayPath, {
    required bool multiplayer,
  }) {
    if (roomStart == null) return replayPath == null || profile.supportsReplay;
    final room = roomStart['room'];
    return multiplayer &&
        replayPath == null &&
        generation != null &&
        room is Map &&
        room['runtimeGeneration'] == generation;
  }

  static bool _generation(Object? value) =>
      value is String && RegExp(r'^[0-9a-f]{64}$').hasMatch(value);

  static bool _buildWords(Object? words) =>
      words is List &&
      (words.length == 3 || words.length == 4) &&
      words.every((word) => word is int && word >= 0 && word <= 0xffffffff);

  // Dynamic dependencies next to the executable can load before the host
  // checks its complete inventory. DATA stays with the resource installer.
  static final _library = RegExp(
    r'^bin/[a-z0-9][a-z0-9._+ -]*\.(?:dll|so(?:\.[0-9]+)*)$',
    caseSensitive: false,
  );

  static String? get _target => switch (Abi.current()) {
    Abi.windowsX64 => 'windows-x64',
    Abi.windowsArm64 => 'windows-arm64',
    Abi.windowsIA32 => 'windows-x86',
    Abi.linuxX64 => 'linux-x64',
    Abi.linuxArm64 => 'linux-arm64',
    Abi.linuxArm => 'linux-arm',
    Abi.linuxIA32 => 'linux-x86',
    _ => null,
  };

  static Future<DesktopRuntime?> installed(
    Directory root,
    Game game, {
    required bool multiplayer,
  }) async {
    if (multiplayer && !game.multiplayer) return null;
    final profile = game.settings.runtime(multiplayer);
    final single = game.settings.runtime(false);
    final room = game.settings.runtime(true);
    // A single-player catalog omits the room profile even when the two
    // modes share an executable. Require its receipt and the ordinary target.
    final soloShared =
        !game.multiplayer &&
        room == null &&
        single?.target == game.id &&
        single?.product == game.multiplayerProduct;
    final shared =
        single != null &&
        single.product == game.multiplayerProduct &&
        single.product == room?.product &&
        single.target == room?.target;
    final product = multiplayer || shared || soloShared
        ? game.multiplayerProduct
        : game.id;
    if (profile != null && profile.product != product) return null;
    final folder = root.uri.resolve('native-runtime/$product/');
    final suffix = Platform.isWindows ? '.exe' : '';
    // Without launch metadata only a verified desktop receipt can select an
    // executable. Do not probe arbitrary files or borrow flags from another mode.
    final expected =
        profile?.target ?? (multiplayer ? '${game.id}-mp' : game.id);
    final path = 'bin/$expected$suffix';
    final entry = File.fromUri(folder.resolve(path));
    final build = File.fromUri(folder.resolve('native-build.json'));
    final runtime = File.fromUri(folder.resolve('native-runtime.json'));
    try {
      if (!await entry.exists()) return null;
      final bytes = await entry.length();
      if (bytes == 0) return null;
      final target = _target;
      if (target == null) return null;
      String? digest;
      String? generation;
      bool? webRtc;
      if (await build.exists()) {
        if (await build.length() > 64 * 1024) return null;
        final receipt = jsonDecode(await build.readAsString());
        if (receipt is! Map ||
            receipt['schema'] != 'eagler-touhou/native-build/1' ||
            receipt['product'] != product ||
            receipt['target'] != target ||
            receipt['entry'] != path ||
            receipt['bytes'] != bytes ||
            receipt['sha256'] is! String) {
          return null;
        }
        digest = receipt['sha256'] as String;
      }
      // Packaging consumes the CMake receipt. The installed release carries
      // the selected executable in its native-runtime.json variant instead.
      if (await runtime.exists()) {
        if (await runtime.length() > 1024 * 1024) return null;
        final declaration = jsonDecode(await runtime.readAsString());
        if (declaration is! Map ||
            declaration['schema'] != 'eagler-touhou/native-runtime/1' ||
            declaration['product'] != product ||
            !_generation(declaration['generation'])) {
          return null;
        }
        final variant = _unique(declaration['variants'], 'target', target);
        if (variant == null || variant['entry'] != path) return null;
        final file = _unique(variant['files'], 'path', path);
        if (file == null ||
            file['bytes'] != bytes ||
            file['sha256'] is! String ||
            digest != null && file['sha256'] != digest) {
          return null;
        }
        digest = file['sha256'] as String;
        generation = declaration['generation'] as String;
        if (declaration.containsKey('compatibility')) {
          final identity = declaration['compatibility'];
          if (identity is! Map ||
              !_generation(identity['generation']) ||
              !_buildWords(identity['buildWords'])) {
            return null;
          }
          generation = identity['generation'] as String;
        }

        // Old hosts negotiate transport themselves. Never take a loose file
        // from a previous installation as a capability of this generation.
        const room = 'bin/native-room.json';
        for (final item in variant['files'] as List) {
          if (item is! Map || item['path'] is! String) return null;
          final name = item['path'] as String;
          if (_library.hasMatch(name)) {
            final library = File.fromUri(folder.resolve(name));
            final hash = item['sha256'];
            if (hash is! String ||
                item['bytes'] != await library.length() ||
                !await verifyFileDigest(library.path, hash)) {
              return null;
            }
          }
          if (name != room) continue;
          if (webRtc != null) return null;
          final profileFile = File.fromUri(folder.resolve(room));
          final size = await profileFile.length();
          if (size > 1024 || item['bytes'] != size) return null;
          final contents = await profileFile.readAsBytes();
          if (sha256.convert(contents).toString() != item['sha256']) {
            return null;
          }
          final value = jsonDecode(utf8.decode(contents));
          if (value is! Map || value['webRtc'] is! bool) return null;
          webRtc = value['webRtc'] as bool;
        }
      } else if (await File.fromUri(folder.resolve('release-manifest.json'))
              .exists() ||
          await File.fromUri(folder.resolve('deployment.json')).exists()) {
        // A partially installed release still needs its runtime manifest.
        return null;
      }
      if ((profile == null || soloShared) && digest == null) return null;
      if (digest != null && !await verifyFileDigest(entry.path, digest)) {
        return null;
      }
      return DesktopRuntime._(
        entry,
        generation,
        webRtc,
        profile ??
            NativeLaunchProfile(
              product: product,
              target: expected,
              flags: const {},
            ),
      );
    } on FormatException {
      return null;
    } on FileSystemException {
      return null;
    }
  }

  static Map? _unique(Object? values, String field, String expected) {
    if (values is! List) return null;
    return values
        .whereType<Map>()
        .where((row) => row[field] == expected)
        .singleOrNull;
  }
}
