import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/desktop_game_session.dart';
import 'package:touhouonline/features/game/data/game_file_picker.dart';
import 'package:touhouonline/features/game/data/game_resources.dart';
import 'package:touhouonline/shared/domain/game.dart';

final _data = Uint8List.fromList([1, 2, 3, 4]);
final _music = Uint8List.fromList([5, 6, 7]);
final _game = _catalogGame('th11');
Game _catalogGame(String game) => Game(
  id: game,
  number: game.substring(2),
  title: game,
  subtitle: '',
  category: BookCategory.windows,
  nameOrder: 0,
  multiplayer: false,
  data: (name: '$game.dat', bytes: _data.length, sha256: _hash(_data)),
  settings: GameSettingsCatalog(
    nativeLaunch: {
      'single': NativeLaunchProfile(
        product: game,
        target: game,
        flags: const {'resourceComponents'},
      ),
    },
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

Uint8List _pack(
  String game,
  Map<String, List<int>> files, {
  bool bad = false,
}) => _zip({
  'manifest.json': utf8.encode(
    jsonEncode({
      'schema': 'eagler-touhou/thcrap-static-pack/1',
      'game': game,
      'language': 'lang_en',
      'runtimeVersion': 'independent',
      'files': [
        for (final entry in files.entries)
          {
            'path': '/thcrap/$game/${entry.key}',
            'bytes': entry.value.length,
            'sha256': bad ? _hash([]) : _hash(entry.value),
          },
      ],
    }),
  ),
  for (final entry in files.entries) 'thcrap/$game/${entry.key}': entry.value,
});

Uint8List _release({
  String game = 'th11',
  String track = '/music/th11_00.ogg',
  bool badMusicHash = false,
  bool collision = false,
  bool missing = false,
}) {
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
        'game': game,
        'runtimeRequirement': {
          'protocol': 'eagler-touhou/1',
          'target': game,
          'dataFile': 'data',
        },
        'files': {
          'data': file('data.dat', '/$game.dat', _data),
          'track': file('track.ogg', track, badMusicHash ? [0, 0, 0] : _music),
          if (collision)
            'copy': file(
              'copy.ogg',
              track.replaceFirst('th20', 'TH20'),
              _music,
            ),
          if (game == 'th11')
            'zh': file('zh.zip', '/__eagler/language/lang_zh-hans.zip', zh),
        },
        'components': {
          'ogg': {
            'type': 'ogg',
            'files': ['track', if (collision) 'copy'],
          },
          if (game == 'th11')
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
    if (!missing) 'track.ogg': _music,
    if (collision) 'copy.ogg': _music,
    if (game == 'th11') 'zh.zip': zh,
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
    'TH12 imports either verified archive and shares optional components',
    () async {
      final catalog = jsonDecode(
        File('assets/game_catalog.json').readAsStringSync(),
      ) as List;
      final row = catalog.singleWhere((entry) => entry['id'] == 'th12') as Map;
      final actual = Game.fromJson(row.cast<String, dynamic>());
      expect(actual.data!.name, 'th12.dat');
      expect(actual.data!.bytes, 31320247);
      expect(actual.preparedData!.file.name, 'th12.data');
      expect(actual.preparedData!.file.bytes, 88852083);
      final prepared = Uint8List.fromList(utf8.encode('TH12PK01'));
      final game = Game.fromJson({
        ...row.cast<String, dynamic>(),
        'data': {
          'name': 'th12.dat',
          'bytes': _data.length,
          'sha256': _hash(_data),
          'prepared': {
            'name': 'th12.data',
            'bytes': prepared.length,
            'sha256': _hash(prepared),
            'layout': actual.preparedData!.layout,
          },
        },
      });
      Future<File> add(String name, Uint8List bytes) =>
          resources.importData(game, _input(name, bytes), progress: (_) {});
      Future<File?> current() => resources.installedGame(game);

      final data = await add('TH12.DATA', prepared);
      expect(data.uri.pathSegments.last, 'th12.data');
      expect((await current())!.path, data.path);
      expect(await resources.installed(game.data), isNull);
      final pack = _pack('th12', {
        'native-translations.bin': [1, 2],
      });
      expect((await add('en.zip', pack)).path, data.path);
      final mounts = await GameResources.nativeMounts(data, 'lang_en');
      expect(mounts.language, isNotNull);
      await data.setLastModified(DateTime(2001));
      final original = await add('th12.dat', _data);
      expect((await current())!.path, original.path);
      expect(await data.readAsBytes(), prepared);
      expect(await GameResources.nativeMounts(original, 'lang_en'), mounts);

      Uint8List zip({String? layout, String? digest}) => _zip({
        'package.json': utf8.encode(
          jsonEncode({
            'schema': 'eagler-touhou/package/1',
            'game': 'th12',
            'runtimeRequirement': {
              'protocol': 'eagler-touhou/1',
              'target': 'th12',
              'dataFile': 'game-data',
              'dataLayout': layout ?? actual.preparedData!.layout,
            },
            'files': {
              'game-data': {
                'source': 'games/th12/th12.data',
                'target': '/th12.data',
                'bytes': prepared.length,
                'sha256': digest ?? _hash(prepared),
              },
            },
          }),
        ),
        'games/th12/th12.data': prepared,
      });
      await original.setLastModified(DateTime(2002));
      expect((await add('web.zip', zip())).path, data.path);
      expect((await current())!.path, data.path);
      for (final (name, bytes, reason) in [
        ('th12.dat', prepared, DataImportError.size),
        ('th12.data', _data, DataImportError.size),
        ('th12.data', Uint8List(prepared.length), DataImportError.checksum),
        ('th12.dat', Uint8List(_data.length), DataImportError.checksum),
        ('web.zip', zip(layout: 'wrong'), DataImportError.archive),
        ('web.zip', zip(digest: _hash(_data)), DataImportError.checksum),
      ]) {
        await expectLater(
          add(name, bytes),
          throwsA(
            isA<GameDataImportException>().having(
              (error) => error.reason,
              'reason',
              reason,
            ),
          ),
        );
        expect((await current())!.path, data.path);
        expect(await original.readAsBytes(), _data);
        expect(await data.readAsBytes(), prepared);
      }
      await data.writeAsBytes(Uint8List(prepared.length));
      expect((await current())!.path, original.path);
      await original.writeAsBytes(Uint8List(_data.length));
      expect(await current(), isNull);
      await expectLater(
        add('en.zip', pack),
        throwsA(isA<GameDataImportException>()),
      );
    },
  );

  test('Declared retail names share one verified archive and preserve it on failure', () async {
    final catalog =
        jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
    for (final id in ['th08', 'th09', 'th10']) {
      final row = catalog.singleWhere((entry) => entry['id'] == id) as Map;
      final game = Game.fromJson({
        ...row.cast<String, dynamic>(),
        'data': {
          ...row['data'] as Map,
          'bytes': _data.length,
          'sha256': _hash(_data),
        },
      });
      Future<File> add(String name, Uint8List bytes) =>
          resources.importData(game, _input(name, bytes), progress: (_) {});
      final file = await add('$id.dat', _data);
      expect(file.uri.pathSegments.last, '$id.data');
      expect((await add('$id.data', _data)).path, file.path);
      if (id == 'th10') {
        expect((await add('TH101.DAT', _data)).path, file.path);
      }
      for (final (name, bytes, reason) in [
        ('wrong.dat', _data, DataImportError.filename),
        ('../$id.dat', _data, DataImportError.filename),
        ('$id.dat', Uint8List(5), DataImportError.size),
        (
          id == 'th10' ? 'th101.dat' : '$id.dat',
          Uint8List(4),
          DataImportError.checksum,
        ),
      ]) {
        await expectLater(
          add(name, bytes),
          throwsA(
            isA<GameDataImportException>().having(
              (e) => e.reason,
              'reason',
              reason,
            ),
          ),
        );
        expect(await file.readAsBytes(), _data);
      }
    }
  });

  test('Desktop mounts selected components and drops stale or mismatched paths', () async {
    final file = await import('release.zip', _release());
    final mounts = await GameResources.nativeMounts(file, 'lang_zh-hans');
    final pack = Directory.fromUri(Directory(mounts.language!).uri.resolve('th11/'));
    List<String> args(String music) => desktopGameArguments(
      _game.settings.runtime(false)!,
      {'music': music},
      locale: 'ja',
      archive: file.path,
      content: 'bin',
      save: 'save',
      room: false,
      replay: null,
      musicDirectory: mounts.music,
      languagePack: pack.path,
    );
    final launched = args('ogg-stream');
    final lang = launched[launched.indexOf('--language-pack') + 1];
    final tracks = launched[launched.indexOf('--music-dir') + 1];
    expect(await File('$lang/st01.msg').readAsBytes(), [8]);
    expect(await File('$tracks/th11_00.ogg').readAsBytes(), _music);
    expect(args('none'), isNot(contains('--music-dir')));
    final index = File.fromUri(file.parent.uri.resolve('resources.json'));
    final entries = jsonDecode(await index.readAsString()) as Map;
    await index.writeAsString(jsonEncode({
      'music': entries['lang_zh-hans'],
      'lang_en': entries['lang_zh-hans'],
    }));
    final invalid = await GameResources.nativeMounts(file, 'lang_en');
    expect(invalid.language, isNull);
    expect(invalid.music, isNull);
  });

  for (final id in ['th12', 'th15', 'th16']) {
    test('$id accepts a web language pack and rolls back invalid imports', () async {
      final game = _catalogGame(id);
      Future<File> add(String name, Uint8List bytes) =>
          resources.importData(game, _input(name, bytes), progress: (_) {});
      final file = await add('$id.dat', _data);
      const texture = 'textures/title-0.png';
      final payload = <String, List<int>>{
        if (id == 'th12')
          'overlay.json': utf8.encode(
            jsonEncode({
              'schema': 'th12-localization-overlay/2',
              'game': id,
              'language': 'lang_en',
              'sourceKind': 'thcrap',
              'sourceExeSha256': '99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417',
              'dialogue': {},
              'dialoguePatches': {},
              'endingPatches': {},
              'spells': {},
              'musicComments': {},
              'textures': {
                'title-0.png': {
                  'path': '/thcrap/th12/$texture',
                  'semantics': 'replace',
                  'width': 1,
                  'height': 1,
                },
              },
            }),
          ),
        texture: [8],
      };
      // Resource generations are keyed by the ZIP bytes, including timestamps.
      final englishZip = _pack(id, payload);
      await add('en.zip', englishZip);
      final en = await GameResources.nativeMounts(file, 'lang_en');
      final dir = '${en.language}/$id';
      expect(await File('$dir/$texture').readAsBytes(), [8]);
      expect((await GameResources.nativeMounts(file, 'ja')).language, isNull);
      if (id == 'th15' || id == 'th16') {
        expect(
          await File('$dir/runtime-language.txt').readAsString(),
          'lang_en',
        );
      }
      await expectLater(
        add('checksum.zip', _pack(id, payload, bad: true)),
        throwsA(isA<GameDataImportException>()),
      );
      await expectLater(
        add(
          'broken.zip',
          _pack(id, {
            ...payload,
            if (id == 'th12') 'overlay.json': utf8.encode('{}'),
            if (id == 'th15' || id == 'th16') 'runtime-language.txt': utf8.encode('ja'),
          }),
        ),
        throwsA(isA<GameDataImportException>()),
      );
      expect(await GameResources.nativeMounts(file, 'lang_en'), en);
      if (id == 'th12') {
        final overlay =
            jsonDecode(utf8.decode(payload['overlay.json']!)) as Map;
        overlay['sourceArchiveSha256'] = 'different';
        await expectLater(
          add(
            'wrong-base.zip',
            _pack(id, {
              ...payload,
              'overlay.json': utf8.encode(jsonEncode(overlay)),
            }),
          ),
          throwsA(isA<GameDataImportException>()),
        );
        overlay.remove('sourceArchiveSha256');
        overlay['textures']['title-0.png']['width'] = 0;
        await expectLater(
          add(
            'wrong-size.zip',
            _pack(id, {
              ...payload,
              'overlay.json': utf8.encode(jsonEncode(overlay)),
            }),
          ),
          throwsA(isA<GameDataImportException>()),
        );
        expect(await GameResources.nativeMounts(file, 'lang_en'), en);
        await add(
          'prepared.zip',
          _pack(id, {
            'native-translations.bin': [9],
          }),
        );
        final old = await GameResources.nativeMounts(file, 'lang_en');
        expect(
          await File('${old.language}/th12/native-translations.bin')
              .readAsBytes(),
          [9],
        );
      }
      await add('retry.zip', englishZip);
      expect(await GameResources.nativeMounts(file, 'lang_en'), en);
    });
  }

  test(
    'TH20 imports its OGG mount and rejects invalid replacement tracks',
    () async {
      final game = _catalogGame('th20');
      const track = '/bgm-ogg/th20_01.ogg';
      Future<File> add(Uint8List zip) =>
          resources.importData(game, _input('th20.zip', zip), progress: (_) {});

      final release = _release(game: game.id, track: track);
      final data = await add(release);
      final mounts = await GameResources.nativeMounts(data, 'ja');
      final music = File('${mounts.music}/th20_01.ogg');
      expect(await music.readAsBytes(), _music);
      for (final invalid in [
        _release(game: game.id, track: '/bgm-ogg/../th20_01.ogg'),
        _release(game: game.id, track: '/music/th20_01.ogg'),
        _release(game: game.id, track: track, missing: true),
        _release(game: game.id, track: track, collision: true),
        _release(game: game.id, track: track, badMusicHash: true),
      ]) {
        await expectLater(
          add(invalid),
          throwsA(isA<GameDataImportException>()),
        );
        expect(await GameResources.nativeMounts(data, 'ja'), mounts);
        expect(await music.readAsBytes(), _music);
        expect(await data.readAsBytes(), _data);
      }
      await expectLater(
        import('th11.zip', _release(track: '/bgm-ogg/th11_00.ogg')),
        throwsA(isA<GameDataImportException>()),
      );
      expect((await add(release)).path, data.path);
    },
  );

  test('a failed component commit does not expose new DATA', () async {
    final file = await import('th11.dat', _data);
    await file.delete();
    final blocked = Directory.fromUri(
      file.parent.uri.resolve('resources.json'),
    );
    await blocked.create();
    final release = _release();
    await expectLater(
      import('release.zip', release),
      throwsA(isA<FileSystemException>()),
    );
    expect(await resources.installedGame(_game), isNull);
    await blocked.delete();
    expect((await import('release.zip', release)).path, file.path);
    final mounts = await GameResources.nativeMounts(file, 'lang_zh-hans');
    expect(await File('${mounts.music}/th11_00.ogg').readAsBytes(), _music);
  });

  test(
    'failure to publish DATA restores the previous component index',
    () async {
      final release = _release();
      final file = await import('release.zip', release);
      await import('zh.zip', _language('lang_zh-hans'));
      final index = File.fromUri(file.parent.uri.resolve('resources.json'));
      final previous = await index.readAsBytes();
      final mounts = await GameResources.nativeMounts(file, 'lang_zh-hans');
      await file.delete();
      final blocked = await Directory(file.path).create();
      await expectLater(
        import('release.zip', release),
        throwsA(isA<FileSystemException>()),
      );
      expect(await index.readAsBytes(), previous);
      expect(await GameResources.nativeMounts(file, 'lang_zh-hans'), mounts);
      await blocked.delete();
      final restored = await import('release.zip', release);
      expect(await restored.readAsBytes(), _data);
    },
  );

  test(
    'retry repairs a damaged resource generation without losing other mounts',
    () async {
      final release = _release();
      final file = await import('release.zip', release);
      await import('en.zip', _language('lang_en'));
      final previous = await GameResources.nativeMounts(file, 'lang_en');
      await File('${previous.music}/th11_00.ogg').writeAsBytes([5, 6, 8]);
      await import('release.zip', release);
      final mounts = await GameResources.nativeMounts(file, 'lang_en');
      expect(await File('${mounts.music}/th11_00.ogg').readAsBytes(), _music);
      expect(mounts.language, previous.language);
      expect(await file.readAsBytes(), _data);
      await import('release.zip', release);
      expect(await GameResources.nativeMounts(file, 'lang_en'), mounts);
    },
  );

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
