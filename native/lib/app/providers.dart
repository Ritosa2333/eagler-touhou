import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../account_api.dart';

/// Process-wide preferences handle. Features receive it through providers
/// instead of constructing their own platform-channel clients.
final sharedPreferencesProvider = Provider<SharedPreferencesAsync>(
  (ref) => SharedPreferencesAsync(),
);

/// Signed-in account transport owned by the provider container.
final accountApiProvider = Provider<AccountApi>((ref) {
  final api = AccountApi(
    sessionStorage: const FlutterSecureStorage(
      mOptions: MacOsOptions(usesDataProtectionKeychain: false),
    ),
  );
  ref.onDispose(api.close);
  return api;
});
