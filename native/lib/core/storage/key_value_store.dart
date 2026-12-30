import 'dart:io';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_linux/shared_preferences_linux.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:shared_preferences_platform_interface/types.dart';
import 'package:shared_preferences_windows/shared_preferences_windows.dart';

const _options = SharedPreferencesOptions();
const _allKeys = GetPreferencesParameters(filter: PreferencesFilters());

/// Launcher-wide key-value persistence.
///
/// Features read and write settings through this store; only `core/storage`
/// imports `shared_preferences`. Keys, encodings and defaults stay with the
/// feature that owns the setting.
class KeyValueStore {
  KeyValueStore([SharedPreferencesAsync? preferences])
    : _preferences = preferences ?? SharedPreferencesAsync(),
      _desktop = preferences == null ? _DesktopPreferences.shared() : null;

  @visibleForTesting
  KeyValueStore.withReadback(SharedPreferencesAsyncPlatform Function() open)
    : _preferences = SharedPreferencesAsync(),
      _desktop = _DesktopPreferences.shared(open);

  final SharedPreferencesAsync _preferences;
  final _DesktopPreferences? _desktop;

  /// Check for edits made by another desktop launcher before reading records
  /// that will be merged and written back together.
  Future<void> refresh() => _desktop?.refresh() ?? Future<void>.value();

  Future<String?> getString(String key) =>
      _desktop?.current.getString(key, _options) ?? _preferences.getString(key);

  Future<void> setString(String key, String value) =>
      _desktop?.write((p) => p.setString(key, value, _options)) ??
      _preferences.setString(key, value);

  /// Use for records whose successful save authorizes deleting a receipt.
  Future<void> commitString(String key, String value) =>
      _desktop?.commit(
        key,
        value,
        (p) => p.setString(key, value, _options),
        (p) => p.getString(key, _options),
      ) ??
      setString(key, value);

  Future<List<String>?> getStringList(String key) =>
      _desktop?.current.getStringList(key, _options) ??
      _preferences.getStringList(key);

  Future<void> setStringList(String key, List<String> value) =>
      _desktop?.write((p) => p.setStringList(key, value, _options)) ??
      _preferences.setStringList(key, value);

  Future<bool?> getBool(String key) =>
      _desktop?.current.getBool(key, _options) ?? _preferences.getBool(key);

  Future<void> setBool(String key, bool value) =>
      _desktop?.write((p) => p.setBool(key, value, _options)) ??
      _preferences.setBool(key, value);

  Future<int?> getInt(String key) =>
      _desktop?.current.getInt(key, _options) ?? _preferences.getInt(key);

  Future<void> setInt(String key, int value) =>
      _desktop?.write((p) => p.setInt(key, value, _options)) ??
      _preferences.setInt(key, value);

  /// Confirm the desktop write before replacing a displayed preference.
  Future<void> commitInt(String key, int value) =>
      _desktop?.commit(
        key,
        value,
        (p) => p.setInt(key, value, _options),
        (p) => p.getInt(key, _options),
      ) ??
      setInt(key, value);

  Future<double?> getDouble(String key) =>
      _desktop?.current.getDouble(key, _options) ?? _preferences.getDouble(key);

  Future<void> setDouble(String key, double value) =>
      _desktop?.write((p) => p.setDouble(key, value, _options)) ??
      _preferences.setDouble(key, value);

  Future<bool> containsKey(String key) async => _desktop == null
      ? _preferences.containsKey(key)
      : (await getKeys()).contains(key);

  Future<Set<String>> getKeys() =>
      _desktop?.current.getKeys(_allKeys, _options) ?? _preferences.getKeys();

  Future<void> remove(String key) =>
      _desktop?.clear({key}) ?? _preferences.remove(key);

  Future<void> clear() => _desktop?.clear(null) ?? _preferences.clear();
}

/// Linux and Windows serialize the entire preferences file, cache its contents
/// and can report success even after an I/O error. Share the active cache and
/// write queue across all stores using the same registered backend.
class _DesktopPreferences {
  _DesktopPreferences(this.current, this._open);
  static final _stores = Expando<_DesktopPreferences>();

  static _DesktopPreferences? shared([
    SharedPreferencesAsyncPlatform Function()? open,
  ]) {
    final platform = SharedPreferencesAsyncPlatform.instance;
    open ??= switch (platform) {
      SharedPreferencesAsyncLinux() => SharedPreferencesAsyncLinux.new,
      SharedPreferencesAsyncWindows() => SharedPreferencesAsyncWindows.new,
      _ => null,
    };
    if (platform == null || open == null) return null;
    return _stores[platform] ??= _DesktopPreferences(platform, open);
  }

  SharedPreferencesAsyncPlatform current;
  final SharedPreferencesAsyncPlatform Function() _open;
  Future<void>? _writes;

  Future<void> _enqueue(Future<void> Function() action) {
    final result = (_writes ?? Future<void>.value()).then((_) => action());
    final tail = result.then<void>((_) {}, onError: (Object _) {});
    _writes = tail;
    tail.then((_) {
      if (identical(_writes, tail)) _writes = null;
    });
    return result;
  }

  Future<void> refresh() => _enqueue(_readLatest);

  Future<void> _readLatest() async {
    // An inaccessible file also looks empty to these plugins. Keep the last
    // readable cache so a failed verification can still be retried.
    final latest = _open();
    if ((await latest.getKeys(_allKeys, _options)).isNotEmpty) {
      current = latest;
    }
  }

  Future<void> write(
    Future<void> Function(SharedPreferencesAsyncPlatform) action,
  ) => _enqueue(() async {
    // Even a write to an unrelated key serializes the entire file.
    await _readLatest();
    await action(current);
  });

  Future<void> clear(Set<String>? keys) => write(
    (p) => p.clear(
      ClearPreferencesParameters(filter: PreferencesFilters(allowList: keys)),
      _options,
    ),
  );

  Future<void> commit<T extends Object>(
    String key,
    T value,
    Future<void> Function(SharedPreferencesAsyncPlatform) write,
    Future<T?> Function(SharedPreferencesAsyncPlatform) read,
  ) => _enqueue(() async {
    // Keep the unverified write out of the visible cache. A second
    // SharedPreferencesAsync would still point to the very same plugin.
    await write(_open());
    final verified = _open();
    final saved = await read(verified);
    if (saved != null) {
      current = verified;
    }
    if (saved != value) {
      throw FileSystemException('Could not verify saved preference', key);
    }
  });
}
