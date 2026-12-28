import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/shared/domain/game.dart';

/// Check the selected entry before executing it, including for --room-generation.
/// Only prepared room packages have a generation. Their host verifies all
/// the remaining files and the compatibility declaration. Local installs may
/// carry just a CMake receipt, or neither document for older solo programs.
class DesktopRuntime {
  const DesktopRuntime._(this.entry, this.generation);

  final File entry;
  final String? generation;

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
    NativeLaunchProfile? profile,
  ) async {
    if (profile == null) return null;
    final folder = root.uri.resolve('native-runtime/${profile.product}/');
    final path = 'bin/${profile.target}${Platform.isWindows ? '.exe' : ''}';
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
      if (await build.exists()) {
        if (await build.length() > 64 * 1024) return null;
        final receipt = jsonDecode(await build.readAsString());
        if (receipt is! Map ||
            receipt['schema'] != 'eagler-touhou/native-build/1' ||
            receipt['product'] != profile.product ||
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
            declaration['product'] != profile.product) {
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
        final identity = declaration.containsKey('compatibility')
            ? declaration['compatibility']
            : declaration;
        if (identity is! Map ||
            identity['generation'] is! String ||
            !RegExp(r'^[0-9a-f]{64}$')
                .hasMatch(identity['generation'] as String)) {
          return null;
        }
        generation = identity['generation'] as String;
      }
      if (digest != null && !await verifyFileDigest(entry.path, digest)) {
        return null;
      }
      return DesktopRuntime._(entry, generation);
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
