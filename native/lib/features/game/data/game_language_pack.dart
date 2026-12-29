import 'dart:convert';
import 'dart:io';

/// Check the extracted static pack before the resource transaction commits.
void prepareGameLanguagePack(
  String directory,
  String game,
  String id,
  Set<String> names,
  String archiveHash,
) {
  if (game == 'th12') {
    if (names.contains('/thcrap/th12/overlay.json')) {
      _checkTh12Overlay(directory, id, names, archiveHash);
    } else if (!names.contains('/thcrap/th12/native-translations.bin')) {
      throw const FormatException('Invalid language pack');
    }
  } else if (game == 'th15' || game == 'th16') {
    // The web shell writes this marker after mounting an offline pack.
    final marker = File('$directory/runtime-language.txt');
    if (names.contains('/thcrap/$game/runtime-language.txt')) {
      if (!marker.existsSync() || marker.readAsStringSync() != id) {
        throw const FormatException('Inconsistent language marker');
      }
    } else {
      marker.writeAsStringSync(id);
    }
  }
}

void _checkTh12Overlay(
  String directory,
  String id,
  Set<String> names,
  String archiveHash,
) {
  final file = File('$directory/overlay.json');
  if (!file.existsSync() || file.lengthSync() > 8 * 1024 * 1024) {
    throw const FormatException('Invalid language pack');
  }
  final overlay = jsonDecode(file.readAsStringSync());
  if (overlay is! Map ||
      overlay['schema'] != 'th12-localization-overlay/2' ||
      overlay['game'] != 'th12' ||
      overlay['language'] != id ||
      overlay['sourceKind'] != 'thcrap' ||
      overlay['sourceExeSha256'] !=
          '99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417' ||
      (overlay.containsKey('sourceArchiveSha256') &&
          overlay['sourceArchiveSha256'] != archiveHash) ||
      overlay['dialogue'] is! Map ||
      overlay['dialoguePatches'] is! Map ||
      overlay['endingPatches'] is! Map ||
      overlay['spells'] is! Map ||
      overlay['musicComments'] is! Map ||
      overlay['textures'] is! Map) {
    throw const FormatException('Invalid language pack');
  }
  final textures = overlay['textures'] as Map;
  if (names.length != textures.length + 1) {
    throw const FormatException('Invalid language pack');
  }
  for (final entry in textures.entries) {
    final path = '/thcrap/th12/textures/${entry.key}';
    final descriptor = entry.value;
    if (descriptor is! Map ||
        descriptor['width'] is! int ||
        (descriptor['width'] as int) < 1 ||
        (descriptor['width'] as int) > 8192 ||
        descriptor['height'] is! int ||
        (descriptor['height'] as int) < 1 ||
        (descriptor['height'] as int) > 8192 ||
        descriptor['path'] != path ||
        descriptor['semantics'] != 'replace' ||
        !names.contains(path)) {
      throw const FormatException('Invalid language pack');
    }
  }
}
