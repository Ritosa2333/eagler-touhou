import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive_io.dart';
import 'package:crypto/crypto.dart';

import 'package:touhouonline/features/game/data/game_file_archive.dart'
    show isGameFilePath;
import 'package:touhouonline/features/game/data/game_language_pack.dart';
import 'package:touhouonline/shared/domain/game.dart';

part 'game_resource_disks.dart';

enum DataImportError { filename, size, checksum, archive, wrongGame }

class GameDataImportException implements Exception {
  const GameDataImportException(this.reason);
  final DataImportError reason;
}

const _invalidArchive = GameDataImportException(DataImportError.archive);
const _checksum = GameDataImportException(DataImportError.checksum);
const _languageSchema = 'eagler-touhou/thcrap-static-pack/1';
final _sha256Pattern = RegExp(r'^[a-f0-9]{64}$');
final _musicTarget = RegExp(r'^/music/([a-zA-Z0-9_-]+\.ogg)$');
final _languageId = RegExp(r'^lang_[a-z0-9-]+$');

typedef ImportedGameResources = ({
  GameData? data,
  Map<String, String> components,
});

Future<ImportedGameResources> extractGameResources(
  String source,
  String target,
  String staging,
  Game game,
) async {
  var data = game.data!;
  final flags = game.settings.runtime(false)?.flags;
  final supportsComponents = flags?.contains('resourceComponents') ?? false;
  final languages = game.settings.languages
      .map((language) => language.id)
      .toSet();
  final zip = _GameZip.open(source);
  try {
    final modern = zip.files.containsKey('package.json');
    final manifest = zip.json(modern ? 'package.json' : 'manifest.json');
    if (manifest['game'] != game.id) {
      throw const GameDataImportException(DataImportError.wrongGame);
    }
    final budget = _ExtractionBudget(game.packageMaxBytes);
    if (supportsComponents && manifest['schema'] == _languageSchema) {
      final id = _checkedLanguage(manifest['language'], languages);
      await _extractLanguage(zip, manifest, id, game, staging, budget);
      return (data: null, components: {id: '$id/thcrap'});
    }

    final Object? declaration;
    final Object? dataSource;
    final Map? descriptors;
    if (modern) {
      final requirement = manifest['runtimeRequirement'];
      final files = manifest['files'];
      if (manifest['schema'] != 'eagler-touhou/package/1' ||
          requirement is! Map ||
          requirement['protocol'] != 'eagler-touhou/1' ||
          requirement['target'] != game.id ||
          requirement['dataFile'] is! String ||
          files is! Map) {
        throw _invalidArchive;
      }
      descriptors = files;
      declaration = files[requirement['dataFile']];
      if (declaration is! Map) throw _invalidArchive;
      final prepared = game.preparedData;
      if (prepared != null &&
          declaration['target'] == '/${prepared.file.name}') {
        if (requirement['dataLayout'] != prepared.layout) throw _invalidArchive;
        if (declaration['sha256'] == null) throw _checksum;
        data = prepared.file;
      } else if (declaration['target'] != '/${data.name}') {
        throw _invalidArchive;
      }
      dataSource = declaration['source'];
    } else {
      descriptors = null;
      if (manifest['schema'] != 'eagler-touhou/game-data-pack/1' &&
          manifest['schema'] != 'eagler-touhou/offline-game-pack/1') {
        throw _invalidArchive;
      }
      declaration = manifest['data'];
      if (declaration is! Map || declaration['path'] != data.name) {
        throw _invalidArchive;
      }
      dataSource = declaration['path'];
    }
    if (dataSource is! String ||
        !isGameFilePath(dataSource) ||
        !zip.files.containsKey(dataSource)) {
      throw _invalidArchive;
    }
    final base = game.pc98?.base;
    if (base != null && declaration['sha256'] == base.sha256) data = base;
    if (declaration['bytes'] != data.bytes ||
        zip.files[dataSource]!.uncompressedSize != data.bytes) {
      throw const GameDataImportException(DataImportError.size);
    }
    final declaredHash = declaration['sha256'];
    if ((!modern || declaredHash != null) &&
        (declaredHash is! String ||
            declaredHash.toLowerCase() != data.sha256)) {
      throw _checksum;
    }
    zip.extract(dataSource, target, data.bytes);
    final parts = manifest['components'];
    final extras = supportsComponents && parts != null;
    final disks =
        game.pc98 != null && parts is Map && parts.containsKey('pc98-manifest');
    if (descriptors == null || (!extras && !disks)) {
      return (data: data, components: <String, String>{});
    }
    if (parts is! Map) throw _invalidArchive;
    budget.consume(data.bytes);
    final components = extras
        ? await _extractComponents(
            zip,
            parts,
            descriptors,
            game,
            languages,
            staging,
            budget,
          )
        : <String, String>{};
    if (disks) {
      await _extractDisks(zip, parts, descriptors, game, staging, budget);
      components['pc98'] = 'pc98';
    }
    return (data: data, components: components);
  } on ArchiveException {
    throw _invalidArchive;
  } on FormatException {
    throw _invalidArchive;
  } finally {
    zip.close();
  }
}

Future<Map<String, String>> _extractComponents(
  _GameZip zip,
  Map components,
  Map descriptors,
  Game game,
  Set<String> languages,
  String staging,
  _ExtractionBudget budget,
) async {
  final installed = <String, String>{};
  final music = components['ogg'];
  if (music != null) {
    if (music is! Map || music['type'] != 'ogg' || music['files'] is! List) {
      throw _invalidArchive;
    }
    final names = <String>{};
    for (final id in music['files'] as List) {
      final file = descriptors[id];
      final path = file is Map ? file['target'] : null;
      final match = path is String ? _musicTarget.firstMatch(path) : null;
      if (file is! Map ||
          match == null ||
          !names.add(path.toString().toLowerCase())) {
        throw _invalidArchive;
      }
      await _extractDeclared(zip, file, '$staging/music/${match[1]}', budget);
    }
    if (names.isNotEmpty) installed['music'] = 'music';
  }
  final language = components['language'];
  if (language != null) {
    if (language is! Map ||
        language['type'] != 'language' ||
        language['entries'] is! List) {
      throw _invalidArchive;
    }
    for (final entry in language['entries'] as List) {
      if (entry is! Map) throw _invalidArchive;
      final id = _checkedLanguage(entry['id'], languages);
      final file = descriptors[entry['file']];
      if (installed.containsKey(id) ||
          file is! Map ||
          file['target'] != '/__eagler/language/$id.zip') {
        throw _invalidArchive;
      }
      final nested = '$staging/$id.zip';
      await _extractDeclared(zip, file, nested, budget);
      final pack = _GameZip.open(nested);
      try {
        await _extractLanguage(
          pack,
          pack.json('manifest.json'),
          id,
          game,
          staging,
          budget,
        );
      } finally {
        pack.close();
        File(nested).deleteSync();
      }
      installed[id] = '$id/thcrap';
    }
  }
  return installed;
}

String _checkedLanguage(Object? id, Set<String> languages) {
  if (id is! String || !_languageId.hasMatch(id) || !languages.contains(id)) {
    throw _invalidArchive;
  }
  return id;
}

Future<void> _extractLanguage(
  _GameZip zip,
  Map manifest,
  String id,
  Game title,
  String staging,
  _ExtractionBudget budget,
) async {
  final game = title.id;
  final files = manifest['files'];
  if (manifest['schema'] != _languageSchema ||
      manifest['game'] != game ||
      manifest['language'] != id ||
      manifest['runtimeVersion'] is! String ||
      files is! List ||
      files.isEmpty ||
      files.length > 256 ||
      zip.files.length != files.length + 1) {
    throw _invalidArchive;
  }
  final names = <String>{};
  for (final file in files) {
    final path = file is Map ? file['path'] : null;
    final bytes = file is Map ? file['bytes'] : null;
    if (path is! String ||
        !path.startsWith('/thcrap/$game/') ||
        !isGameFilePath(path.substring(1)) ||
        !names.add(path.toLowerCase()) ||
        bytes is! int ||
        bytes <= 0 ||
        bytes > _GameZip.componentLimit ||
        zip.files[path.substring(1)]?.uncompressedSize != bytes) {
      throw _invalidArchive;
    }
    budget.consume(bytes);
    final output = '$staging/$id$path';
    zip.extract(path.substring(1), output, bytes);
    if (game == 'th12' || file.containsKey('sha256')) {
      final digest = file['sha256'];
      if (digest is! String ||
          !_sha256Pattern.hasMatch(digest) ||
          (await sha256.bind(File(output).openRead()).first).toString() !=
              digest) {
        throw _checksum;
      }
    }
  }
  try {
    prepareGameLanguagePack(
      '$staging/$id/thcrap/$game',
      game,
      id,
      names,
      title.data!.sha256,
    );
  } on FormatException {
    throw _invalidArchive;
  }
}

Future<void> _extractDeclared(
  _GameZip zip,
  Map file,
  String output,
  _ExtractionBudget budget,
) async {
  final source = file['source'];
  final bytes = file['bytes'];
  final digest = file['sha256'];
  if (source is! String ||
      !isGameFilePath(source) ||
      bytes is! int ||
      bytes <= 0 ||
      bytes > _GameZip.componentLimit ||
      zip.files[source]?.uncompressedSize != bytes ||
      digest is! String ||
      !_sha256Pattern.hasMatch(digest)) {
    throw _invalidArchive;
  }
  budget.consume(bytes);
  zip.extract(source, output, bytes);
  if ((await sha256.bind(File(output).openRead()).first).toString() != digest) {
    throw _checksum;
  }
}

class _ExtractionBudget {
  _ExtractionBudget(this.remaining);
  int remaining;

  void consume(int bytes) {
    remaining -= bytes;
    if (remaining < 0) {
      throw const GameDataImportException(DataImportError.size);
    }
  }
}

class _GameZip {
  _GameZip._(this.input, this.files);

  static const componentLimit = 32 * 1024 * 1024;
  final InputFileStream input;
  final Map<String, ZipFileHeader> files;

  factory _GameZip.open(String source) {
    final input = InputFileStream(source)..byteOrder = ByteOrder.littleEndian;
    try {
      final files = <String, ZipFileHeader>{};
      final names = <String>{};
      for (final header in ZipDirectory().headers(input, verify: true)) {
        final path = header.filename;
        final directory = path.endsWith('/');
        final name = directory ? path.substring(0, path.length - 1) : path;
        if (!isGameFilePath(name) ||
            !names.add(name.toLowerCase()) ||
            names.length > 4096) {
          throw _invalidArchive;
        }
        if (!directory) files[path] = header;
      }
      return _GameZip._(input, files);
    } on Exception catch (error) {
      input.closeSync();
      if (error is ArchiveException || error is FormatException) {
        throw _invalidArchive;
      }
      rethrow;
    }
  }

  Map json(String path) {
    final output = OutputMemoryStream();
    _verified(path, 1024 * 1024).decompress(output);
    final manifest = jsonDecode(utf8.decode(output.getBytes()));
    if (manifest is! Map || manifest['game'] is! String) throw _invalidArchive;
    return manifest;
  }

  void extract(String path, String destination, int maxBytes) {
    final source = _verified(path, maxBytes);
    File(destination).parent.createSync(recursive: true);
    final output = OutputFileStream(destination);
    try {
      source.decompress(output);
    } finally {
      output.closeSync();
    }
    if (File(destination).lengthSync() != files[path]!.uncompressedSize) {
      throw _invalidArchive;
    }
  }

  ZipFile _verified(String path, int maxBytes) {
    final header = files[path];
    if (header == null ||
        header.uncompressedSize <= 0 ||
        header.uncompressedSize > maxBytes ||
        header.generalPurposeBitFlag & 1 != 0 ||
        header.compressionMethod != 0 && header.compressionMethod != 8) {
      throw _invalidArchive;
    }
    final kind = (header.externalFileAttributes >> 16) & 0xf000;
    final file = header.file;
    if (kind != 0 && kind != 0x8000 ||
        file == null ||
        file.uncompressedSize != header.uncompressedSize) {
      throw _invalidArchive;
    }
    return file
      ..verify = true
      ..throwOnError = true;
  }

  void close() => input.closeSync();
}
