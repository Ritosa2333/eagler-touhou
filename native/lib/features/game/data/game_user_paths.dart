part of 'game_user_files.dart';

// Older native launchers supplied an already scoped root without selecting
// a save language. The game appended its default jp folder even inside chs.
// Select the whole profile so replay, configuration and score stay together.
// Inspect names only. Do not move files or create a directory while browsing.
Future<Directory> _languageSaveDirectory(Directory folder, String score) async {
  final legacy = Directory.fromUri(
    await _checkedLocation(folder, 'jp', directory: true),
  );
  if (!await legacy.exists()) return folder;
  Future<bool> has(Directory root, String path) async =>
      File.fromUri(await _checkedLocation(root, path)).exists();

  // With both scores present, continue the one played by the old game.
  if (await has(legacy, score)) return legacy;
  if (await has(folder, score)) return folder;
  if (await has(legacy, 'th10.cfg')) return legacy;
  final replays = Directory.fromUri(
    await _checkedLocation(legacy, 'replay', directory: true),
  );
  if (await replays.exists() &&
      !await replays.list(followLinks: false).isEmpty) {
    return legacy;
  }
  return folder;
}

Future<Uri> _checkedLocation(
  Directory root,
  String path, {
  bool directory = false,
}) async {
  if (!isGameFilePath(path)) {
    throw const GameFileError(GameFileIssue.invalidPath);
  }
  final parts = path.split('/');
  var uri = root.uri;
  for (final (index, part) in parts.indexed) {
    final isDirectory = directory || index < parts.length - 1;
    final entity = uri.resolveUri(Uri(pathSegments: [part]));
    final type = await FileSystemEntity.type(
      File.fromUri(entity).path,
      followLinks: false,
    );
    if (type != FileSystemEntityType.notFound &&
        type !=
            (isDirectory
                ? FileSystemEntityType.directory
                : FileSystemEntityType.file)) {
      throw const GameFileError(GameFileIssue.cannotReadLocal);
    }
    uri = isDirectory ? uri.resolveUri(Uri(pathSegments: [part, ''])) : entity;
  }
  return uri;
}
