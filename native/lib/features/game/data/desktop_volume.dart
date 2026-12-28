import 'dart:convert';
import 'dart:io';

// Read only after a child has stopped, or before starting its replacement.
// The game publishes by rename so a crash cannot expose half a record.
Future<Map<String, int>> recoverVolumes(
  File receipt,
  Map<String, int> baseline,
  bool global,
  Future<Map<String, int>> Function(Map<String, int>, String?) save,
) async {
  if (!await receipt.exists()) return save(const {}, null);
  Object? data;
  if (await receipt.length() <= 192) {
    try {
      data = jsonDecode(utf8.decode(await receipt.readAsBytes()));
    } on FormatException {
      // Discard an invalid record. A failed preference save stays retryable.
    }
  }
  final changes = <String, int>{};
  if (data is Map && data['global'] == (global ? 1 : 0)) {
    for (final key in ['bgmVolume', 'sfxVolume']) {
      final initial = data[key == 'bgmVolume' ? 'initial' : 'initialSfx'];
      final value = data[key];
      if (initial == baseline[key] &&
          value is int &&
          value >= 0 &&
          value <= 100 &&
          value != initial) {
        changes[key] = value;
      }
    }
  }
  final run = data is Map ? data['volumeRun'] : null;
  final accepted = await save(changes, run is String ? run : null);
  await receipt.delete();
  return accepted;
}
