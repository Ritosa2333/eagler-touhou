import 'package:uuid/uuid.dart';

/// A receipt belongs to the process that was given these values. A new owner
/// is published together with any recovered changes before the next launch.
class GameVolumeSession {
  GameVolumeSession(this._write);

  final String run = const Uuid().v4();
  final Future<Map<String, int>> Function(
    Map<String, int> changes,
    String? source,
    String? next,
  )
  _write;

  Future<Map<String, int>> prepare(Map<String, int> changes, String? source) =>
      _write(changes, source, run);

  Future<Map<String, int>> finish(Map<String, int> changes, String? source) {
    // Read the saved levels without consuming either launch's ownership.
    if (source != null && source != run) return _write(const {}, null, null);
    // Older desktop programs return an untagged record in their save directory.
    return _write(changes, run, null);
  }
}
