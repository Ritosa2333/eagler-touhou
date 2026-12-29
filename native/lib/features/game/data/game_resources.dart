import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:path_provider/path_provider.dart';

import 'package:touhouonline/features/game/data/game_resource_zip.dart';
import 'package:touhouonline/features/game/data/game_file_picker.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/lobby/data/site_manifest.dart';

export 'game_resource_zip.dart' show DataImportError, GameDataImportException;

typedef NativeGameResources = ({
  String? music,
  String? language,
  String? content,
});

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

  Future<File> _destination(GameData data, {GameData? owner}) async {
    if (!RegExp(r'^[a-zA-Z0-9._-]+\.(data|dat)$').hasMatch(data.name) ||
        !RegExp(r'^[a-f0-9]{64}$').hasMatch(data.sha256) ||
        (owner != null && !RegExp(r'^[a-f0-9]{64}$').hasMatch(owner.sha256)) ||
        data.bytes <= 0) {
      throw const FormatException('Invalid installed game data descriptor');
    }
    final app = await _appDirectory();
    return File.fromUri(
      app.uri.resolve('game-data/${owner?.sha256 ?? data.sha256}/${data.name}'),
    );
  }

  Future<File?> installed(GameData? data) async {
    if (data == null) return null;
    return _verified(await _destination(data), data);
  }

  Future<File?> _verified(File file, GameData data) async {
    if (!await file.exists() || await file.length() != data.bytes) return null;
    return await verifyFileDigest(file.path, data.sha256) ? file : null;
  }

  // Both formats use the same game assets and component index. Keep the
  // original DAT intact and prefer the most recently imported valid file.
  Future<File?> installedGame(Game game) async {
    final data = game.data;
    final disks = game.pc98;
    if (disks != null) {
      final full = await installed(data);
      if (full != null &&
          (disks.base != null || await _embeddedDisks(full, game))) {
        return full;
      }
      final base = disks.base == null ? full : await installed(disks.base);
      if (base == null) return null;
      final mount = await nativeMounts(base, '', disks: true);
      return mount.content != null &&
              await _installedDisks(Directory(mount.content!), disks.disks)
          ? base
          : null;
    }
    final prepared = game.preparedData?.file;
    if (data == null || prepared == null) return installed(data);
    final original = await _destination(data);
    final alternative = await _destination(prepared, owner: data);
    final imported = await alternative.stat();
    if (imported.type != FileSystemEntityType.file) {
      return _verified(original, data);
    }
    if (imported.modified.isAfter((await original.stat()).modified)) {
      return await _verified(alternative, prepared) ??
          await _verified(original, data);
    }
    return await _verified(original, data) ??
        await _verified(alternative, prepared);
  }

  static Future<NativeGameResources> nativeMounts(
    File data,
    String language, {
    bool disks = false,
  }) async {
    final entries = await _resourceIndex(data.parent);
    String? locate(String key) {
      final path = entries[key];
      if (path is! String) return null;
      final component = key == 'music' || key == 'pc98' ? key : '$key/thcrap';
      if (_resourcePath.firstMatch(path)?.group(1) != component) return null;
      final dir = Directory.fromUri(data.parent.uri.resolve('resources/$path'));
      return dir.existsSync() ? dir.path : null;
    }

    return (
      music: disks ? null : locate('music'),
      language: disks ? null : locate(language),
      content: disks ? locate('pc98') : null,
    );
  }

  Future<File> importData(
    Game game,
    GameFileInput source, {
    required void Function(DataImportProgress) progress,
  }) async {
    final original = game.data;
    if (original == null) {
      throw const GameDataImportException(DataImportError.filename);
    }
    final name = source.name.toLowerCase();
    final zipped = name.endsWith('.zip');
    final prepared = game.preparedData?.file;
    final data = prepared != null && name == prepared.name.toLowerCase()
        ? prepared
        : original;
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

    final target = await _destination(data, owner: original);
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
      ImportedGameResources imported = (data: data, components: {});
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
      final selected = imported.data;
      if (selected != null &&
          !await verifyFileDigest(draft.path, selected.sha256)) {
        throw const GameDataImportException(DataImportError.checksum);
      }
      if (game.pc98 != null &&
          !imported.components.containsKey('pc98') &&
          !await _embeddedDisks(draft, game)) {
        throw const GameDataImportException(DataImportError.archive);
      }
      final owner = game.pc98 == null ? original : null;
      final destination = selected == null
          ? target
          : await _destination(selected, owner: owner);
      if (imported.components.isEmpty) {
        return await draft.rename(destination.path);
      }
      final generation = (await sha256.bind(sourceFile.openRead()).first)
          .toString();
      return await _installResources(
        destination,
        game,
        draft,
        staging,
        generation,
        imported,
      );
    } finally {
      await transaction.delete(recursive: true);
    }
  }

  Future<File> _installResources(
    File target,
    Game game,
    File draft,
    Directory staging,
    String generation,
    ImportedGameResources imported,
  ) async {
    final key = target.parent.path;
    final previous = _pendingInstalls[key];
    final installation = Completer<void>();
    _pendingInstalls[key] = installation.future;
    try {
      await previous;
      final active = imported.data == null ? await installedGame(game) : target;
      if (active == null) {
        throw const GameDataImportException(DataImportError.archive);
      }
      final index = await _resourceIndex(target.parent);
      final transaction = draft.parent.uri;
      final components = Directory.fromUri(
        target.parent.uri.resolve('resources/'),
      );
      await components.create(recursive: true);
      final destination = Directory.fromUri(components.uri.resolve(generation));
      if (imported.components.containsKey('pc98') &&
          await destination.exists() &&
          !await _installedDisks(
            Directory.fromUri(destination.uri.resolve('pc98/')),
            game.pc98!.disks,
          )) {
        // Move the damaged copy into this import's temporary directory only
        // after the replacement has passed every block and image check.
        await destination.rename(transaction.resolve('damaged').toFilePath());
      }
      if (!await destination.exists()) await staging.rename(destination.path);
      if (imported.data != null) await draft.rename(target.path);
      for (final entry in imported.components.entries) {
        index[entry.key] = '$generation/${entry.value}';
      }
      final indexDraft = File.fromUri(transaction.resolve('resources.json'));
      await indexDraft.writeAsString(jsonEncode(index), flush: true);
      await indexDraft.rename(_resourceIndexFile(target.parent).path);
      return active;
    } finally {
      installation.complete();
      if (_pendingInstalls[key] == installation.future) {
        _pendingInstalls.remove(key);
      }
    }
  }
}

final _resourcePath = RegExp(
  r'^[a-f0-9]{64}/(music|pc98|lang_[a-z0-9-]+/thcrap)$',
);

// Older catalogs describe either a complete DATA or just the shared files.
// Inspect the already verified DATA index before accepting a bare import.
Future<bool> _embeddedDisks(File data, Game game) async {
  final input = await data.open();
  try {
    final header = await input.read(12);
    if (header.length != 12 ||
        ascii.decode(header.sublist(0, 8)) != 'EPC98PK1') {
      return false;
    }
    final size = ByteData.sublistView(header).getUint32(8, Endian.little);
    if (size < 2 || size > 4 * 1024 * 1024) return false;
    final index = jsonDecode(utf8.decode(await input.read(size)));
    if (index is! Map ||
        index['game'] != game.id ||
        index['schema'] != 'eagler-touhou/pc98-content/1' ||
        index['files'] is! List) {
      return false;
    }
    final paths = {
      for (final file in index['files'] as List)
        if (file is Map) file['path'],
    };
    return game.pc98!.disks.every(
      (name) => paths.contains(name) || paths.contains('disks/$name'),
    );
  } on FormatException {
    return false;
  } finally {
    await input.close();
  }
}

Future<bool> _installedDisks(Directory directory, List<String> disks) async {
  try {
    final checks = jsonDecode(
      await File.fromUri(directory.uri.resolve('checksums.json'))
          .readAsString(),
    );
    if (checks is! Map) return false;
    for (final name in disks) {
      final file = File.fromUri(directory.uri.resolve(name));
      if ((await sha256.bind(file.openRead()).first).toString() !=
          checks[name]) {
        return false;
      }
    }
    return true;
  } on FileSystemException {
    return false;
  } on FormatException {
    return false;
  }
}

File _resourceIndexFile(Directory data) =>
    File.fromUri(data.uri.resolve('resources.json'));

Future<Map<String, Object?>> _resourceIndex(Directory data) async {
  final file = _resourceIndexFile(data);
  if (!await file.exists()) return {};
  try {
    final index = jsonDecode(await file.readAsString());
    return index is Map<String, dynamic> ? index : {};
  } on FormatException {
    return {};
  }
}

Future<bool> verifyFileDigest(String path, String expected) =>
    Isolate.run(() async {
      final digest = await sha256.bind(File(path).openRead()).first;
      return digest.toString() == expected;
    });
