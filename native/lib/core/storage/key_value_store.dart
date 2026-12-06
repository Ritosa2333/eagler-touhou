import 'package:shared_preferences/shared_preferences.dart';

/// Launcher-wide key-value persistence.
///
/// Features read and write settings through this store; only `core/storage`
/// imports `shared_preferences`. Keys, encodings and defaults stay with the
/// feature that owns the setting.
class KeyValueStore {
  KeyValueStore([SharedPreferencesAsync? preferences])
    : _preferences = preferences ?? SharedPreferencesAsync();

  final SharedPreferencesAsync _preferences;

  Future<String?> getString(String key) => _preferences.getString(key);

  Future<void> setString(String key, String value) =>
      _preferences.setString(key, value);

  Future<List<String>?> getStringList(String key) =>
      _preferences.getStringList(key);

  Future<void> setStringList(String key, List<String> value) =>
      _preferences.setStringList(key, value);

  Future<bool?> getBool(String key) => _preferences.getBool(key);

  Future<void> setBool(String key, bool value) =>
      _preferences.setBool(key, value);

  Future<int?> getInt(String key) => _preferences.getInt(key);

  Future<void> setInt(String key, int value) => _preferences.setInt(key, value);

  Future<double?> getDouble(String key) => _preferences.getDouble(key);

  Future<void> setDouble(String key, double value) =>
      _preferences.setDouble(key, value);

  Future<bool> containsKey(String key) => _preferences.containsKey(key);

  Future<Set<String>> getKeys() => _preferences.getKeys();

  Future<void> remove(String key) => _preferences.remove(key);

  Future<void> clear() => _preferences.clear();
}
