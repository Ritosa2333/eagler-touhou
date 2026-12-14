import 'package:flutter/foundation.dart';

import 'package:touhouonline/core/storage/key_value_store.dart';

class GameFavorites extends ChangeNotifier {
  GameFavorites(this._storage, this.ids);
  final KeyValueStore _storage;
  final Set<String> ids;

  static Future<GameFavorites> load(KeyValueStore storage) async =>
      GameFavorites(
        storage,
        (await storage.getStringList('library.favorites'))?.toSet() ?? {},
      );

  Future<void> toggle(String id) async {
    if (!ids.remove(id)) ids.add(id);
    notifyListeners();
    await _storage.setStringList('library.favorites', ids.toList());
  }
}
