import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/game_file_picker.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/shared/domain/game.dart';

final _data = Uint8List.fromList([1, 2, 3, 4]);
final _music = Uint8List.fromList([5, 6, 7]);
final _game = Game(
  id: 'th11',
  number: '11',
  title: 'th11',
  subtitle: '',
  category: BookCategory.windows,
  nameOrder: 0,
  multiplayer: false,
  data: (name: 'th11.dat', bytes: _data.length, sha256: _hash(_data)),
  settings: const GameSettingsCatalog(
    languages: [
      (id: 'lang_zh-hans', title: '中文', bytes: 1),
      (id: 'lang_en', title: 'English', bytes: 1),
    ],
  ),
);

String _hash(List<int> bytes) => sha256.convert(bytes).toString();

Uint8List _zip(Map<String, List<int>> files) {
  final archive = Archive();
  for (final entry in files.entries) {
    archive.addFile(ArchiveFile(entry.key, entry.value.length, entry.value));
  }
  return Uint8List.fromList(ZipEncoder().encode(archive));
}

Uint8List _language(String id, {String path = 'thcrap/th11/st01.msg'}) => _zip({
  'manifest.json': utf8.encode(
    jsonEncode({
      'schema': 'eagler-touhou/thcrap-static-pack/1',
      'game': 'th11',
      'language': id,
      'runtimeVersion': 'independent',
      'files': [
        {'path': '/$path', 'bytes': 1},
      ],
    }),
  ),
  path: [8],
});

Uint8List _release({bool badMusicHash = false}) {
  final zh = _language('lang_zh-hans');
  Map<String, Object> file(String source, String target, List<int> bytes) => {
    'source': source,
    'target': target,
    'bytes': bytes.length,
    'sha256': _hash(bytes),
  };
  return _zip({
    'package.json': utf8.encode(
      jsonEncode({
        'schema': 'eagler-touhou/package/1',
        'game': 'th11',
        'runtimeRequirement': {
          'protocol': 'eagler-touhou/1',
          'target': 'th11',
          'dataFile': 'data',
        },
        'files': {
          'data': file('data.dat', '/th11.dat', _data),
          'track': file(
            'track.ogg',
            '/music/th11_00.ogg',
            badMusicHash ? [0, 0, 0] : _music,
          ),
          'zh': file('zh.zip', '/__eagler/language/lang_zh-hans.zip', zh),
        },
        'components': {
          'ogg': {
            'type': 'ogg',
            'files': ['track'],
          },
          'language': {
            'type': 'language',
            'entries': [
              {'id': 'lang_zh-hans', 'file': 'zh'},
            ],
          },
        },
      }),
    ),
    'data.dat': _data,
    'track.ogg': _music,
    'zh.zip': zh,
  });
}

GameFileInput _input(String name, Uint8List bytes) => (
  name: name,
  length: () async => bytes.length,
  read: () => Stream.value(bytes),
);

void main() {
  late GameResources resources;
  Future<File> import(String name, Uint8List bytes) =>
      resources.importData(_game, _input(name, bytes), progress: (_) {});

  setUp(() async {
    final root = await Directory.systemTemp.createTemp('th11-resources-');
    addTearDown(() => root.delete(recursive: true));
    resources = GameResources(appDirectory: () async => root);
  });

  test(
    'release and standalone imports keep independent native mounts',
    () async {
      final release = _release();
      final file = await import('release.zip', release);
      final chinese = await GameResources.nativeMounts(file, 'lang_zh-hans');
      expect(await File('${chinese.music}/th11_00.ogg').readAsBytes(), _music);
      expect(await File('${chinese.language}/th11/st01.msg').readAsBytes(), [
        8,
      ]);
      expect((await GameResources.nativeMounts(file, 'ja')).language, isNull);

      await import('english.zip', _language('lang_en'));
      final english = await GameResources.nativeMounts(file, 'lang_en');
      expect(await File('${english.language}/th11/st01.msg').readAsBytes(), [
        8,
      ]);
      expect(english.music, chinese.music);
      await import('th11.dat', _data);
      expect(await GameResources.nativeMounts(file, 'lang_zh-hans'), chinese);

      await expectLater(
        import('retry.zip', _release(badMusicHash: true)),
        throwsA(
          isA<GameDataImportException>().having(
            (error) => error.reason,
            'reason',
            DataImportError.checksum,
          ),
        ),
      );
      expect(await GameResources.nativeMounts(file, 'lang_en'), english);
      expect(await GameResources.nativeMounts(file, 'lang_zh-hans'), chinese);
      expect((await import('retry.zip', release)).path, file.path);
      expect(await GameResources.nativeMounts(file, 'lang_en'), english);
    },
  );

  test(
    'standalone translation requires DATA and rejects unsafe paths',
    () async {
      await expectLater(
        import('english.zip', _language('lang_en')),
        throwsA(isA<GameDataImportException>()),
      );
      final file = await import('th11.dat', _data);
      await expectLater(
        import(
          'english.zip',
          _language('lang_en', path: 'thcrap/th11/../other.msg'),
        ),
        throwsA(isA<GameDataImportException>()),
      );
      expect(await GameResources.nativeMounts(file, 'lang_en'), (
        music: null,
        language: null,
      ));
    },
  );
}
