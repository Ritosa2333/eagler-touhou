import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:touhouonline/features/game/data/game_file_archive.dart';
import 'package:touhouonline/features/game/data/game_file_picker.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/shared/domain/game.dart';

Game _soew({String directory = 'rep'}) => Game(
  id: 'th02',
  number: '02',
  title: 'SoEW',
  subtitle: '',
  category: BookCategory.pc98,
  nameOrder: 0,
  multiplayer: true,
  files: GameFilesCatalog(
    score: 'soew-native-scores.dat',
    normal: ReplayCatalog.fromJson({
      'namespace': 'soew/save',
      'prefix': 'th02',
      'directory': directory,
      'filename': true,
      'extensions': ['rep'],
      'sharedExtensionSlot': false,
      'slots': 0,
    }),
    multiplayer: const ReplayCatalog(
      namespace: 'soew/savemp',
      prefix: 'th02',
      extensions: [],
    ),
  ),
);

GameFileInput _file(String name, List<int> bytes, {int? length}) => (
  name: name,
  length: () async => length ?? bytes.length,
  read: () => Stream<List<int>>.value(bytes),
);

Uint8List _sign(Uint8List bytes) {
  var hash = 2166136261;
  for (final b in [...bytes.take(28), ...bytes.skip(32)]) {
    hash = (hash ^ b) * 16777619 & 0xffffffff;
  }
  ByteData.sublistView(bytes).setUint32(28, hash, Endian.little);
  return bytes;
}

// Minimal digital or pointer recordings. Versions 4 and 5 use the stage 2
// pre-boss chapter with the legacy and calibrated entry rules respectively.
Uint8List _record(int version, {int mode = 0}) {
  final start = switch (version) {
    1 => 32,
    4 => 192,
    5 => 193,
    _ => 168,
  };
  final header = Uint8List(start)..setAll(0, ascii.encode('SOEWRPLY'));
  final data = ByteData.sublistView(header);
  final stage = version >= 4 ? 1 : 0;
  final count = mode.isOdd ? 512 : 1;
  header[8] = version;
  header[16] = stage;
  header[22] = mode;
  data.setUint32(24, count, Endian.little);
  if (version > 1) {
    header[49] = 1;
    header[50] = stage;
    header[51] = header[55] = 1 << stage;
    header[54] = 1;
    data.setUint32(60, count, Endian.little);
    data.setUint32(96 + 12 * stage, count, Endian.little);
  }
  if (version >= 4) header.setAll(168, [1, 51, 0, 6, 17]);
  if (version == 5) header[192] = 1;
  final width = mode < 2 ? 4 : 10;
  final events = Uint8List(count * width);
  for (var i = 0; i < count; i++) {
    if (version > 1) events[i * width + 1] = 4;
    if (width == 10) events[i * width + 9] = 1;
  }
  return _sign(
    Uint8List.fromList([
      ...header,
      ...(mode.isOdd ? zlib.encode(events) : events),
    ]),
  );
}

// ReplayFile.cpp stores a 60-byte header, a round and four counted queues.
Uint8List _th075(String name) => Uint8List(91)
  ..setAll(0, ascii.encode(name))
  ..setAll(8, [12, 25])
  ..[14] = 1
  ..[74] = 1
  ..[78] = 2;

Uint8List _zip(Map<String, List<int>> files) {
  final archive = Archive();
  for (final entry in files.entries) {
    archive.addFile(ArchiveFile.bytes(entry.key, entry.value));
  }
  return ZipEncoder().encodeBytes(archive);
}

Matcher _issue(GameFileIssue issue) =>
    throwsA(isA<GameFileError>().having((e) => e.issue, 'issue', issue));

void main() {
  final games =
      jsonDecode(File('assets/game_catalog.json').readAsStringSync()) as List;
  final th075 = Game.fromJson(games.singleWhere((row) => row['id'] == 'th075'));
  const kind = GameUserFileKind.replay;
  final wrong = _issue(GameFileIssue.wrongGameFormat);
  late Directory root;
  late GameUserFiles files;
  late GameFileWorkspace soew, fighter;
  late List<Uint8List> exports;
  GameFileWorkspace workspace(Game game, {bool multiplayer = false}) =>
      files.workspace(game, multiplayer: multiplayer, language: 'jp')!;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('rep-');
    addTearDown(() => root.delete(recursive: true));
    exports = [];
    files = GameUserFiles(
      appDirectory: () async => root,
      exporter: (_, file) async {
        exports.add(await file.readAsBytes());
        return true;
      },
    );
    soew = workspace(_soew());
    fighter = workspace(th075);
  });

  test(
    'native slots and loose recordings share the manager and ZIP namespace',
    () async {
      final base = await soew.directory();
      final slot = File.fromUri(base.uri.resolve('rep/slot-00.rep'));
      await slot.parent.create(recursive: true);
      final first = _record(1);
      await slot.writeAsBytes(first);
      expect((await soew.replays()).single.path, 'replay/slot-00.rep');
      expect((await soew.replayFile('replay/slot-00.rep')).uri, slot.uri);
      final next = _record(3, mode: 1);
      final rows = await Future.wait([
        soew.importFile(kind, _file('slot-00.REP', next)),
        soew.importFile(kind, _file('Run.REP', first)),
        soew.importFile(kind, _file('Run.REP', next)),
      ]);
      expect(rows, [
        ['replay/th02_ud0000.rep'],
        ['replay/Run.rep'],
        ['replay/th02_ud0001.rep'],
      ]);
      expect(await slot.readAsBytes(), first);
      await soew.renameReplay('replay/Run.rep', 'Stage.rep');
      expect(await soew.exportReplay('replay/Stage.rep'), isTrue);
      expect(exports.single, first);
      await soew.deleteReplay('replay/Stage.rep');
      expect(await soew.exportReplays(), isTrue);
      final zip = ZipDecoder().decodeBytes(exports.last);
      expect(zip.files.map((f) => f.name), [
        'replay/slot-00.rep',
        'replay/th02_ud0000.rep',
        'replay/th02_ud0001.rep',
      ]);
      expect(
        await soew.importFile(kind, _file('replays.zip', exports.last)),
        hasLength(3),
      );
      expect(await soew.replays(), hasLength(6));
      expect(
        await Directory.fromUri(base.uri.resolve('replay/')).exists(),
        isFalse,
      );
      expect(await slot.readAsBytes(), first);
    },
  );

  test(
    'shared .rep extension keeps TH075 names and isolates both formats',
    () async {
      final th02 = _record(2);
      final other = _th075('PLAYER');
      expect(fighter.replay.directory, 'replay');
      await expectLater(
        fighter.importFile(kind, _file('other.rep', th02)),
        wrong,
      );
      await expectLater(
        soew.importFile(kind, _file('other.rep', other)),
        wrong,
      );
      final mixed = _zip({'first.rep': th02, 'nested/next.rep': other});
      for (final target in [soew, fighter]) {
        await expectLater(
          target.importFile(kind, _file('mixed.zip', mixed)),
          wrong,
        );
        expect(await target.replays(), isEmpty);
      }
      await fighter.importFile(kind, _file('Player.REP', other));
      final path = (await fighter.replays()).single.path;
      expect(path, 'replay/Player.REP');
      final file = await fighter.replayFile(path);
      expect(await file.readAsBytes(), other);
      await file.writeAsBytes(th02);
      await expectLater(fighter.replayFile(path), wrong);
      await fighter.deleteReplay(path);
      await fighter.importFile(kind, _file('named.rep', _th075('SOEWRPLY')));
      expect(await fighter.replays(), hasLength(1));
      await expectLater(
        soew.withArchivedReplay(
          'review.rep',
          other,
          (_, _) async => fail('wrong format played'),
        ),
        wrong,
      );
      await expectLater(
        workspace(
          _soew(),
          multiplayer: true,
        ).importFile(kind, _file('mp.rep', th02)),
        wrong,
      );
    },
  );

  test('interrupted copies and rejected ZIPs leave existing files intact for retries', () async {
    final original = _record(3, mode: 2);
    await soew.importFile(kind, _file('old.rep', original));
    final retry = _record(5, mode: 3);
    await expectLater(
      soew.importFile(
        kind,
        _file('new.rep', retry.sublist(0, 25), length: retry.length),
      ),
      _issue(GameFileIssue.incompleteFile),
    );
    final partial = _zip({'new.rep': retry, 'bad.rep': retry.sublist(0, 25)});
    await expectLater(soew.importFile(kind, _file('pack.zip', partial)), wrong);
    expect((await soew.replays()).single.path, 'replay/old.rep');
    expect(await soew.importFile(kind, _file('new.rep', retry)), [
      'replay/new.rep',
    ]);
    expect(
      await (await soew.replayFile('replay/old.rep')).readAsBytes(),
      original,
    );
    expect(
      await (await soew.replayFile('replay/new.rep')).readAsBytes(),
      retry,
    );
    expect(
      await Directory.fromUri(root.uri.resolve('game-file-staging/'))
          .list()
          .isEmpty,
      isTrue,
    );
  });

  test('all five layouts and legal input encodings load before any file is published', () async {
    final samples = {
      for (var v = 1; v <= 5; v++)
        for (var mode = 0; mode <= (v <= 2 ? 0 : 3); mode++)
          'v$v-$mode.rep': _record(v, mode: mode),
    };
    final added = await soew.importFile(kind, _file('all.zip', _zip(samples)));
    expect(added, hasLength(14));
    for (final entry in samples.entries) {
      final file = await soew.replayFile('replay/${entry.key}');
      expect(await file.readAsBytes(), entry.value);
    }
  });

  test('checksum and signed malformed events, splits, practice and deflate are rejected', () async {
    final pointer = _record(5, mode: 2);
    final packed = _record(4, mode: 1);
    for (final bad in [
      Uint8List.fromList(pointer)..[32] ^= 1,
      _sign(Uint8List.fromList(pointer)..[8] = 6),
      _sign(Uint8List.fromList(pointer)..[22] = 4),
      _sign(Uint8List.fromList(pointer)..[24] = 0),
      _sign(Uint8List.fromList(pointer)..[54] = 0x81),
      _sign(Uint8List.fromList(pointer)..[51] = 3),
      _sign(Uint8List.fromList(pointer)..[108] = 2),
      _sign(Uint8List.fromList(pointer)..[112] = 1),
      _sign(Uint8List.fromList(pointer)..[169] = 50),
      _sign(Uint8List.fromList(pointer)..[177] = 1),
      _sign(Uint8List.fromList(pointer)..[192] = 0),
      _sign(Uint8List.fromList(pointer)..[193] = 1),
      _sign(Uint8List.fromList(pointer)..[194] = 12),
      _sign(Uint8List.fromList(pointer)..[196] = 2),
      _sign(Uint8List.fromList(pointer)..[202] = 2),
      _sign(Uint8List.fromList(pointer)..[202] = 11),
      _sign(Uint8List.fromList(packed)..[25] = 1),
      _sign(packed.sublist(0, packed.length - 1)),
      _sign(Uint8List.fromList([...packed, ...packed.skip(packed.length - 4)])),
    ]) {
      await expectLater(soew.importFile(kind, _file('bad.rep', bad)), wrong);
    }
    expect(await soew.replays(), isEmpty);
  });

  test(
    'a directory is one checked segment and virtual paths cannot escape it',
    () async {
      final bytes = _record(1);
      for (final name in ['..', '../out', 'a/b', r'a\b', 'C:', 'NUL', '']) {
        final target = workspace(_soew(directory: name));
        await expectLater(
          target.importFile(kind, _file('safe.rep', bytes)),
          _issue(GameFileIssue.invalidPath),
        );
      }
      await expectLater(
        soew.importFile(
          kind,
          _file('entry.zip', _zip({'../escape.rep': bytes})),
        ),
        _issue(GameFileIssue.archiveInvalidPath),
      );
      await expectLater(
        soew.importFile(kind, _file('../escape.rep', bytes)),
        _issue(GameFileIssue.invalidPath),
      );
      final target = workspace(_soew(directory: 'ReP'));
      final entry = (await target.importFile(
        kind,
        _file('safe.rep', bytes),
      )).single;
      expect(
        (await target.replayFile(entry)).uri.pathSegments,
        contains('ReP'),
      );
      await expectLater(
        target.renameReplay(entry, '../outside.rep'),
        _issue(GameFileIssue.replayNameRequired),
      );
      await expectLater(
        target.replayFile('rep/../safe.rep'),
        _issue(GameFileIssue.wrongReplayName),
      );
      expect(await target.replays(), hasLength(1));
    },
  );
}
