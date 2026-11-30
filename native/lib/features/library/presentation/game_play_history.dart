import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class GamePlayHistory extends ChangeNotifier {
  GamePlayHistory._(this._storage, this._dates);

  static const _key = 'library.play-history';
  static const _limit = 20;
  static const _maxMillis = 8640000000000000;

  final SharedPreferencesAsync _storage;
  Map<String, DateTime> _dates;
  Future<void> _saving = Future.value();

  Iterable<String> get recentIds => _dates.keys;

  DateTime? lastPlayed(String id) => _dates[id];

  static Future<GamePlayHistory> load(SharedPreferencesAsync storage) async {
    final dates = <String, DateTime>{};
    try {
      final saved = jsonDecode(await storage.getString(_key) ?? '{}');
      if (saved is Map<String, dynamic>) {
        for (final MapEntry(:key, :value) in saved.entries) {
          if (value is int && value > 0 && value <= _maxMillis) {
            dates[key] = DateTime.fromMillisecondsSinceEpoch(
              value,
              isUtc: true,
            );
            if (dates.length >= _limit) break;
          }
        }
      }
    } on Exception catch (error) {
      debugPrint('Could not read play history: $error');
    }
    return GamePlayHistory._(storage, dates);
  }

  Future<void> record(String id, {DateTime? playedAt}) {
    _dates = {
      id: playedAt ?? DateTime.now(),
      for (final entry
          in _dates.entries.where((e) => e.key != id).take(_limit - 1))
        entry.key: entry.value,
    };
    final value = jsonEncode(
      _dates.map((id, date) => MapEntry(id, date.millisecondsSinceEpoch)),
    );
    _saving = _saving.then((_) async {
      try {
        await _storage.setString(_key, value);
      } on Exception catch (error) {
        debugPrint('Could not save play history: $error');
      }
    });
    notifyListeners();
    return _saving;
  }
}
