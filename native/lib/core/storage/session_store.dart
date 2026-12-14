import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Credential persistence backed by the platform keychain.
///
/// Account transport saves and restores its session cookie here. macOS uses
/// the file-based keychain so unsigned development builds can read it back.
class SessionStore {
  const SessionStore([
    FlutterSecureStorage storage = const FlutterSecureStorage(
      mOptions: MacOsOptions(usesDataProtectionKeychain: false),
    ),
  ]) : _storage = storage;

  final FlutterSecureStorage _storage;

  Future<String?> read({required String key}) => _storage.read(key: key);

  /// A null [value] removes the entry.
  Future<void> write({required String key, required String? value}) =>
      _storage.write(key: key, value: value);
}
