import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';

import 'package:crypto/crypto.dart';
import 'package:path_provider/path_provider.dart';

import 'package:touhouonline/features/game/data/game_resource_zip.dart';
import 'package:touhouonline/features/game/data/game_file_picker.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/lobby/data/site_manifest.dart';

export 'game_resource_zip.dart' show DataImportError, GameDataImportException;

typedef NativeGameResources = ({String? music, String? language});

enum DataImportPhase { copying, extracting, verifying }

typedef DataImportProgress = ({DataImportPhase phase, int? percent});
typedef GamePackageReference = ({Uri address, String? hint});

class GameResources {
  GameResources({
    Uri? origin,
    Future<Directory> Function()? appDirectory,
    Future<GameFileInput?> Function()? picker,
    Future<GamePackageReference?> Function()? reference,
  }) : _appDirectory = appDirectory ?? getApplicationSupportDirectory,
       _picker = picker ?? (() => pickGameFile(const ['dat', 'data', 'zip'])),
       _reference = reference ?? (() => _readReference(origin));

  static final _pendingInstalls = <String, Future<void>>{};

  final Future<Directory> Function() _appDirectory;
  final Future<GameFileInput?> Function() _picker;
  final Future<GamePackageReference?> Function() _reference;

  Future<GameFileInput?> pick() => _picker();
  Future<GamePackageReference?> reference() => _reference();

  static Future<GamePackageReference?> _readReference(Uri? origin) async {
    if (origin == null) return null;
    final client = HttpClient();
    try {
      final manifest = await readSiteManifest(
        origin,
        client,
        const Duration(seconds: 8),
      );
      final fallback = (manifest['shared'] as Map)['gameDataFallback'];
      if (fallback is! Map || fallback['url'] is! String) return null;
      final address = Uri.tryParse(fallback['url'] as String);
      if (address == null ||
          address.scheme != 'https' ||
          address.host.isEmpty ||
          address.userInfo.isNotEmpty) {
        return null;
      }
      return (
        address: address,
        hint: fallback['hint'] is String ? fallback['hint'] as String : null,
      );
    } finally {
      client.close(force: true);
    }
  }

  Future<File> _destination(GameData data) async {
    if (!RegExp(r'^[a-zA-Z0-9._-]+\.(data|dat)$').hasMatch(data.name) ||
        !RegExp(r'^[a-f0-9]{64}$').hasMatch(data.sha256) ||
        data.bytes <= 0) {
      throw const FormatException('Invalid installed game data descriptor');
    }
    final app = await _appDirectory();
    return File.fromUri(
      app.uri.resolve('game-data/${data.sha256}/${data.name}'),
    );
  }

  Future<File?> installed(GameData? data) async {
    if (data == null) return null;
    final file = await _destination(data);
    if (!await file.exists() || await file.length() != data.bytes) return null;
    return await verifyFileDigest(file.path, data.sha256) ? file : null;
  }

  static Future<NativeGameResources> nativeMounts(
    File data,
    String language,
  ) async {
    final entries = await _resourceIndex(data.parent);
    String? locate(String key) {
      final path = entries[key];
      if (path is! String) return null;
      final component = key == 'music' ? 'music' : '$key/thcrap';
      if (_resourcePath.firstMatch(path)?.group(1) != component) return null;
      final dir = Directory.fromUri(data.parent.uri.resolve('resources/$path'));
      return dir.existsSync() ? dir.path : null;
    }

    return (music: locate('music'), language: locate(language));
  }

  Future<File> importData(
    Game game,
    GameFileInput source, {
    required void Function(DataImportProgress) progress,
  }) async {
    final data = game.data;
    if (data == null) {
      throw const GameDataImportException(DataImportError.filename);
    }
    final name = source.name.toLowerCase();
    final zipped = name.endsWith('.zip');
    if (!zipped &&
        name != data.name.toLowerCase() &&
        !game.dataAliases.any((alias) => alias.toLowerCase() == name)) {
      throw const GameDataImportException(DataImportError.filename);
    }
    final declaredLength = await source.length();
    final limit = zipped ? game.packageMaxBytes : data.bytes;
    if (declaredLength != null &&
        (declaredLength <= 0 ||
            declaredLength > limit ||
            !zipped && declaredLength != data.bytes)) {
      throw const GameDataImportException(DataImportError.size);
    }

    final target = await _destination(data);
    await target.parent.create(recursive: true);
    final transaction = await target.parent.createTemp('import-');
    final draft = File.fromUri(transaction.uri.resolve(data.name));
    final sourceFile = zipped
        ? File.fromUri(transaction.uri.resolve('package.zip'))
        : draft;
    try {
      final output = await sourceFile.open(mode: FileMode.writeOnly);
      var bytes = 0;
      int? previousPercent;
      final total = zipped ? declaredLength : data.bytes;
      progress((
        phase: DataImportPhase.copying,
        percent: total == null ? null : 0,
      ));
      try {
        await for (final chunk in source.read()) {
          bytes += chunk.length;
          if (bytes > limit ||
              declaredLength != null && bytes > declaredLength) {
            throw const GameDataImportException(DataImportError.size);
          }
          await output.writeFrom(chunk);
          final percent = total == null ? null : bytes * 100 ~/ total;
          if (percent != previousPercent) {
            previousPercent = percent;
            progress((phase: DataImportPhase.copying, percent: percent));
          }
        }
        await output.flush();
      } finally {
        await output.close();
      }
      if (bytes == 0 ||
          declaredLength != null && bytes != declaredLength ||
          !zipped && bytes != data.bytes) {
        throw const GameDataImportException(DataImportError.size);
      }
      final staging = Directory.fromUri(transaction.uri.resolve('resources/'));
      ImportedGameResources imported = (hasData: true, components: {});
      if (zipped) {
        progress((phase: DataImportPhase.extracting, percent: null));
        final archivePath = sourceFile.path;
        final outputPath = draft.path;
        final resourcePath = staging.path;
        imported = await Isolate.run(
          () =>
              extractGameResources(archivePath, outputPath, resourcePath, game),
        );
      }
      progress((phase: DataImportPhase.verifying, percent: null));
      if (imported.hasData && !await verifyFileDigest(draft.path, data.sha256)) {
        throw const GameDataImportException(DataImportError.checksum);
      }
      if (imported.components.isEmpty) return await draft.rename(target.path);
      final generation = (await sha256.bind(sourceFile.openRead()).first)
          .toString();
      await _installResources(
        target,
        data,
        draft,
        staging,
        generation,
        imported,
      );
      return target;
    } finally {
      await transaction.delete(recursive: true);
    }
  }

  Future<void> _installResources(
    File target,
    GameData data,
    File draft,
    Directory staging,
    String generation,
    ImportedGameResources imported,
  ) async {
    final previous = _pendingInstalls[target.path];
    final installation = Completer<void>();
    _pendingInstalls[target.path] = installation.future;
    try {
      await previous;
      if (!imported.hasData && await installed(data) == null) {
        throw const GameDataImportException(DataImportError.archive);
      }
      final index = await _resourceIndex(target.parent);
      final components = Directory.fromUri(
        target.parent.uri.resolve('resources/'),
      );
      await components.create(recursive: true);
      final destination = Directory.fromUri(components.uri.resolve(generation));
      if (!await destination.exists()) await staging.rename(destination.path);
      if (imported.hasData) await draft.rename(target.path);
      for (final entry in imported.components.entries) {
        index[entry.key] = '$generation/${entry.value}';
      }
      final indexDraft = File.fromUri(
        draft.parent.uri.resolve('resources.json'),
      );
      await indexDraft.writeAsString(jsonEncode(index), flush: true);
      await indexDraft.rename(_resourceIndexFile(target.parent).path);
    } finally {
      installation.complete();
      if (_pendingInstalls[target.path] == installation.future) {
        _pendingInstalls.remove(target.path);
      }
    }
  }
}

final _resourcePath = RegExp(
  r'^[a-f0-9]{64}/(music|lang_[a-z0-9-]+/thcrap)$',
);

File _resourceIndexFile(Directory data) =>
    File.fromUri(data.uri.resolve('resources.json'));

Future<Map<String, Object?>> _resourceIndex(Directory data) async {
  final file = _resourceIndexFile(data);
  if (!await file.exists()) return {};
  return Map<String, Object?>.from(
    jsonDecode(await file.readAsString()) as Map,
  );
}

Future<bool> verifyFileDigest(String path, String expected) =>
    Isolate.run(() async {
      final digest = await sha256.bind(File(path).openRead()).first;
      return digest.toString() == expected;
    });
