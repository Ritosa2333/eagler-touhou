part of 'game_file_archive.dart';

// The SoEW native format shares .rep with TH075. Its fixed header, event
// sequence and terminal split table follow native-solo/src/native_replay.hpp.
const _wrongReplay = GameFileError(GameFileIssue.wrongGameFormat);
const _soewLimit = 193 + 10 * 1000000;

// The SDL slot browser on Linux recognizes only the lowercase .rep suffix.
String replayImportName(String game, String name) => game == 'th02'
    ? name.replaceFirst(RegExp(r'\.rep$', caseSensitive: false), '.rep')
    : name;

void _checkRep(String game, String path) {
  final file = File(path).openSync();
  try {
    final length = file.lengthSync();
    final header = file.readSync(15);
    final soew =
        header.length >= 8 && String.fromCharCodes(header, 0, 8) == 'SOEWRPLY';
    if (game != 'th02') {
      // TH075 starts with the player's eight-byte name, then a month and
      // day. A real date differs from every SoEW little-endian version.
      if (soew &&
          !(length >= 90 &&
              header[8] >= 1 &&
              header[8] <= 12 &&
              header[9] >= 1 &&
              header[9] <= 31 &&
              header[14] >= 1 &&
              header[14] <= 8)) {
        throw _wrongReplay;
      }
      return;
    }
    if (!soew) throw _wrongReplay;
    if (length < 36 || length > _soewLimit) throw _wrongReplay;
    file.setPositionSync(0);
    final bytes = file.readSync(length);
    if (bytes.length != length) throw _wrongReplay;
    _checkSoew(bytes);
  } finally {
    file.closeSync();
  }
}

void _checkSoew(Uint8List bytes) {
  final data = ByteData.sublistView(bytes);
  final version = data.getUint16(8, Endian.little);
  final start = switch (version) {
    1 => 32,
    2 || 3 => 168,
    4 => 192,
    5 => 193,
    _ => throw _wrongReplay,
  };
  final mode = data.getUint16(22, Endian.little);
  final count = data.getUint32(24, Endian.little);
  if (bytes.length <= start ||
      mode > (version < 3 ? 0 : 3) ||
      count == 0 ||
      count > 1000000) {
    throw _wrongReplay;
  }
  final width = mode & 2 == 0 ? 4 : 10;
  final compressed = mode.isOdd;
  final expected = width * count;
  final payload = Uint8List.sublistView(bytes, start);
  if (compressed ? payload.length >= expected : payload.length != expected) {
    throw _wrongReplay;
  }

  var hash = 2166136261;
  for (var i = 0; i < bytes.length; i++) {
    if (i >= 28 && i < 32) continue;
    hash = ((hash ^ bytes[i]) * 16777619) & 0xffffffff;
  }
  if (hash != data.getUint32(28, Endian.little)) throw _wrongReplay;
  _checkStart(bytes, data, version);
  final events = compressed ? _inflateEvents(payload, expected) : payload;
  _checkEvents(bytes, data, version, events, width);
}

// The native decoder consumes exactly one zlib stream. Keep the input cursor
// so even trailing data with a second copy of the Adler checksum is rejected.
Uint8List _inflateEvents(Uint8List bytes, int expected) {
  if (bytes.length < 6 ||
      bytes[0] & 15 != 8 ||
      bytes[0] > 0x78 ||
      bytes[1] & 32 != 0 ||
      (bytes[0] * 256 + bytes[1]) % 31 != 0) {
    throw _wrongReplay;
  }
  final input = InputMemoryStream(Uint8List.sublistView(bytes, 2));
  final output = _EventBuffer(expected);
  try {
    final stream = Inflate.stream(input, output: output, throwOnError: true);
    if (!stream.isFinished || input.length != 4 || output.length != expected) {
      throw _wrongReplay;
    }
  } on FormatException {
    throw _wrongReplay;
  } on RangeError {
    throw _wrongReplay;
  }
  final events = output.getBytes();
  if (getAdler32(events) !=
      ByteData.sublistView(bytes).getUint32(bytes.length - 4)) {
    throw _wrongReplay;
  }
  return events;
}

final class _EventBuffer extends OutputMemoryStream {
  _EventBuffer(this.limit) : super(size: limit);
  final int limit;

  @override
  set length(int value) {
    if (value > limit) throw _wrongReplay;
    super.length = value;
  }
}

void _checkStart(Uint8List b, ByteData data, int version) {
  final flags = data.getUint16(10, Endian.little);
  final stage = b[16], rank = b[18];
  final practice = version >= 4;
  final extra = flags & 32 != 0;
  final rules = version == 1 ? 1 : b[54];
  if (stage > 5 ||
      b[17] > 2 ||
      rank > 4 ||
      b[19] > (practice ? 5 : 4) ||
      b[20] > (practice ? 5 : 3) ||
      b[21] > 2 ||
      (flags & 4 != 0 && stage != 3) ||
      (flags & 8 != 0 && stage != 4) ||
      (extra && (stage != 5 || rank != 4)) ||
      flags > (rules == 1 ? 63 : 127)) {
    throw _wrongReplay;
  }
  if (rules != 1) {
    final story = stage == 0 && rank < 4 && !extra;
    if (version != 3 ||
        (rules != 0x80 && rules != 0x81) ||
        flags & 12 != 0 ||
        !(story || rules == 0x81 && extra)) {
      throw _wrongReplay;
    }
  }
  if (version == 1) return;
  final time = data.getUint64(32, Endian.little);
  final length = b[48];
  if (time < 0 ||
      time > 253402300799 ||
      length > 8 ||
      b[49] < 1 ||
      b[49] > 3 ||
      b[52] > 5 ||
      b[53] > 5) {
    throw _wrongReplay;
  }
  for (var i = 0; i < 8; i++) {
    final c = b[40 + i];
    if (i < length ? c < 32 || c > 126 : c != 0) throw _wrongReplay;
  }
  if (practice) _checkPractice(b, version, flags);
}

// Chapter IDs are sparse. The last ID per stage is the calibrated pre-boss
// entry introduced by v5 (practice_targets.hpp).
void _checkPractice(Uint8List b, int version, int flags) {
  const chapters = [
    [0, 1, 43, 44, 45],
    [0, 2, 46, 47, 48, 49, 50],
    [0, 3, 51, 52, 53, 54, 55],
    [0, 4, 5, 56, 57, 58, 59, 60],
    [0, 61],
    [0, 6, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71],
  ];
  final stage = b[16], rank = b[18];
  final section = b[168], chapter = b[169] - 1, phase = b[170];
  if (flags > 3 ||
      (stage == 5) != (rank == 4) ||
      section > 5 ||
      section == 4 ||
      (section == 5 && stage != 3) ||
      (section == 2 && stage == 4) ||
      (section == 1 ? !chapters[stage].contains(chapter) : chapter != -1) ||
      phase > const [3, 3, 5, 7, 5, 5][stage] ||
      (phase != 0 && (section != 3 || b[174] != 1)) ||
      b[171] > (rank == 0 ? 10 : 22) ||
      b[172] < 1 ||
      b[172] > 80 ||
      b[173] > 3 ||
      b[174] > 1 ||
      b[175] > 1 ||
      b[176] > 1 ||
      b.getRange(177, 184).any((v) => v != 0) ||
      (version == 5 && (b[192] != 1 || chapter != chapters[stage].last))) {
    throw _wrongReplay;
  }
}

void _checkEvents(
  Uint8List b,
  ByteData header,
  int version,
  Uint8List events,
  int width,
) {
  final data = ByteData.sublistView(events);
  var stage = b[16], ticks = 0;
  var played = false, declined = false;
  final boundaries = List.filled(6, 0);
  for (var i = 0; i < events.length; i += width) {
    final kind = events[i], flags = events[i + 1];
    final context = flags >> 2;
    final input = data.getUint16(i + 2, Endian.little);
    if (declined && version != 1) throw _wrongReplay;
    if (width == 10) {
      final low = data.getUint32(i + 4, Endian.little);
      final high = data.getUint16(i + 8, Endian.little);
      final motion = high >> 8;
      if ((low != 0 || high != 0) &&
          (kind != 0 ||
              context != 1 ||
              low & 4095 != 0 ||
              motion & ~0x1b != 0 ||
              motion & 1 == 0 ||
              motion & 10 == 10)) {
        throw _wrongReplay;
      }
    }
    if (kind == 0) {
      if (input & 0x0a00 != 0 ||
          context > 4 ||
          (version == 1) != (context == 0) ||
          (version >= 4 && context == 3)) {
        throw _wrongReplay;
      }
      ticks++;
      played = true;
    } else {
      if (!played || version >= 4 || kind > 2 || input != 0 || flags != 0) {
        throw _wrongReplay;
      }
      if (kind == 2) {
        declined = true;
      } else {
        if (stage >= 4) throw _wrongReplay;
        boundaries[stage++] = ticks;
        played = false;
      }
    }
  }
  if (version == 1) return;
  if (b[50] != stage ||
      header.getUint32(60, Endian.little) != ticks ||
      declined && b[49] != 2) {
    throw _wrongReplay;
  }
  final mask = (1 << (stage + 1)) - (1 << b[16]);
  if (b[51] != mask || b[55] != mask) throw _wrongReplay;
  boundaries[stage] = ticks;
  for (var i = 0; i < 6; i++) {
    final score = header.getUint32(72 + 4 * i, Endian.little);
    final count = header.getUint32(96 + 12 * i, Endian.little);
    final state = header.getUint64(100 + 12 * i, Endian.little);
    if (count != boundaries[i] ||
        (count == 0 && (score != 0 || state != 0)) ||
        (i == stage &&
            (score != header.getUint32(56, Endian.little) ||
                state != header.getUint64(64, Endian.little)))) {
      throw _wrongReplay;
    }
  }
}
