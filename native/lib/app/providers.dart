import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/core/storage/session_store.dart';

/// Process-wide key-value store. Features receive it through providers
/// instead of constructing their own platform-channel clients.
final keyValueStoreProvider = Provider<KeyValueStore>((ref) => KeyValueStore());

/// Keychain-backed credential store for the account session cookie.
final sessionStoreProvider = Provider<SessionStore>(
  (ref) => const SessionStore(),
);

/// Signed-in account transport owned by the provider container.
final accountApiProvider = Provider<AccountApi>((ref) {
  final api = AccountApi(sessionStorage: ref.watch(sessionStoreProvider));
  ref.onDispose(api.close);
  return api;
});
