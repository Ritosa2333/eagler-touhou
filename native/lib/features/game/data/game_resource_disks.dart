part of 'game_resource_zip.dart';

// Offline packages contain the common DATA and one set of content-addressed
// blocks. The host reads a gzip image from --content for each mode/language.
Future<void> _extractDisks(
  _GameZip zip,
  Map components,
  Map files,
  Game game,
  String staging,
  _ExtractionBudget budget,
) async {
  final policy = game.pc98!;
  Set component(String id) {
    final part = components[id];
    if (part is! Map || part['type'] != 'pc98-disk' || part['files'] is! List) {
      throw _invalidArchive;
    }
    return (part['files'] as List).toSet();
  }

  final descriptor = files['pc98-disk-manifest'];
  if (descriptor is! Map ||
      descriptor['target'] != '/pc98/disks.json' ||
      !component('pc98-manifest').contains('pc98-disk-manifest') ||
      descriptor['bytes'] is! int ||
      descriptor['bytes'] > 1024 * 1024) {
    throw _invalidArchive;
  }
  if (policy.manifestSha256 != null &&
      descriptor['sha256'] != policy.manifestSha256) {
    throw _checksum;
  }
  final temporary = File('$staging/part');
  await _extractDeclared(zip, descriptor, temporary.path, budget);
  final manifest = jsonDecode(await temporary.readAsString());
  if (manifest is! Map ||
      manifest['game'] != game.id ||
      manifest['schema'] != 'eagler-touhou/pc98-disks/2') {
    throw _invalidArchive;
  }
  final images = manifest['files'], blocks = manifest['blocks'];
  if (blocks is! Map ||
      images is! List ||
      images.length != policy.disks.length) {
    throw _invalidArchive;
  }

  final cache = <String, Uint8List>{};
  Future<Uint8List> block(String hash) async {
    final prior = cache[hash];
    if (prior != null) return prior;
    final spec = blocks[hash], file = files['pc98-block:$hash'];
    final size = spec is Map ? spec['bytes'] : null;
    if (spec is! Map ||
        spec['sha256'] != hash ||
        spec['file'] != 'disk-blocks/$hash.gz' ||
        size is! int ||
        size <= 0 ||
        size > 256 * 1024 ||
        file is! Map ||
        file['target'] != '/pc98/disk-blocks/$hash.gz' ||
        file['bytes'] is! int ||
        file['bytes'] > 512 * 1024 ||
        file['bytes'] != spec['packedBytes'] ||
        file['sha256'] != spec['packedSha256']) {
      throw _invalidArchive;
    }
    await _extractDeclared(zip, file, temporary.path, budget);
    final raw = Uint8List(size);
    var offset = 0;
    await for (final chunk in temporary.openRead().transform(gzip.decoder)) {
      if (offset + chunk.length > size) throw _invalidArchive;
      raw.setAll(offset, chunk);
      offset += chunk.length;
    }
    if (offset != size || sha256.convert(raw).toString() != hash) {
      throw _checksum;
    }
    return cache[hash] = raw;
  }

  final checks = <String, String>{};
  for (final disk in images) {
    if (disk is! Map) throw _invalidArchive;
    final path = disk['path'], ids = disk['blocks'], size = disk['imageBytes'];
    if (path is! String ||
        !isGameFilePath(path) ||
        !policy.disks.contains(path) ||
        checks.containsKey(path) ||
        size is! int ||
        size <= 0 ||
        size > 256 * 1024 * 1024 ||
        ids is! List ||
        ids.isEmpty ||
        ids.length > 1024) {
      throw _invalidArchive;
    }
    budget.consume(size);
    final members = component('pc98-disk:${path.replaceAll('/', ':')}');
    final image = Uint8List(size);
    var offset = 0;
    for (final hash in ids) {
      if (hash is! String ||
          !_sha256Pattern.hasMatch(hash) ||
          !members.contains('pc98-block:$hash')) {
        throw _invalidArchive;
      }
      final bytes = await block(hash);
      if (offset + bytes.length > size) throw _invalidArchive;
      image.setAll(offset, bytes);
      offset += bytes.length;
    }
    if (offset != size ||
        sha256.convert(image).toString() != disk['imageSha256']) {
      throw _checksum;
    }
    final output = File('$staging/pc98/$path');
    await output.parent.create(recursive: true);
    final packed = gzip.encode(image);
    await output.writeAsBytes(packed);
    checks[path] = sha256.convert(packed).toString();
  }
  await temporary.delete();
  await File('$staging/pc98/checksums.json').writeAsString(jsonEncode(checks));
}
