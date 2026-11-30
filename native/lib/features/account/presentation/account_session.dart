import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';

enum AccountRestoreStatus { idle, checking, failed }

class AccountSession extends ChangeNotifier {
  AccountSession(this.api);

  final AccountApi api;
  final socialRevision = ValueNotifier(0);
  final cloudSaveRevision = ValueNotifier(0);
  AccountIdentity? _identity;
  AccountRestoreStatus _restoreStatus = AccountRestoreStatus.idle;
  Future<void>? _restoring;
  bool _disposed = false;
  int _webSessionGeneration = 0;
  Timer? _expiry;
  AccountIdentity? get identity => _identity;
  AccountRestoreStatus get restoreStatus => _restoreStatus;

  Future<void> restore() {
    if (!api.canRestoreSession || _identity != null || _disposed) {
      return Future<void>.value();
    }
    return _restoring ??= _readSavedSession();
  }

  Future<void> _readSavedSession() async {
    final generation = _webSessionGeneration;
    _restoreStatus = AccountRestoreStatus.checking;
    notifyListeners();
    try {
      final user = await api.restoreSession();
      if (_disposed || generation != _webSessionGeneration) return;
      _restoreStatus = AccountRestoreStatus.idle;
      if (user != null) {
        _adopt(user);
      } else {
        notifyListeners();
      }
    } catch (_) {
      if (!_disposed && generation == _webSessionGeneration) {
        _restoreStatus = AccountRestoreStatus.failed;
        notifyListeners();
      }
    } finally {
      _restoring = null;
    }
  }

  Future<void> refreshIdentity() async {
    final previous = _identity;
    if (previous == null) return;
    final updated = await api.session();
    if (!identical(_identity, previous)) return;
    if (updated == null || updated.username != previous.username) {
      expireIfUnauthorized(
        const AccountRequestException(401, 'SIGN_IN_REQUIRED'),
      );
    } else {
      _adopt(updated);
    }
  }

  Future<void> syncWebSession(Uri source, Cookie? cookie) async {
    if (_disposed) return;
    final generation = ++_webSessionGeneration;
    final previous = _identity;
    final known = api.webSessionCookie;
    final sameSession =
        known?.name == cookie?.name && known?.value == cookie?.value;
    _expiry?.cancel();
    if (!sameSession) _identity = null;
    _restoreStatus = AccountRestoreStatus.checking;
    notifyListeners();
    try {
      final user = await api.acceptWebSession(source, cookie);
      if (_disposed || generation != _webSessionGeneration) return;
      if (user != null) {
        _adopt(user);
        api.invalidateProfile(user.username);
      } else {
        _identity = null;
        _restoreStatus = AccountRestoreStatus.idle;
        notifyListeners();
      }
      if (user != null || previous?.username != _identity?.username) {
        socialRevision.value++;
        cloudSaveRevision.value++;
      }
    } catch (_) {
      if (!_disposed && generation == _webSessionGeneration) {
        _identity = null;
        _restoreStatus = AccountRestoreStatus.failed;
        notifyListeners();
      }
      rethrow;
    }
  }

  Future<void> signIn(String identity, String password) async {
    await _restoring;
    if (_disposed) return;
    final user = await api.signIn(identity, password);
    if (!_disposed) _adopt(user);
  }

  void _adopt(AccountIdentity identity) {
    _restoreStatus = AccountRestoreStatus.idle;
    _identity = identity;
    _expiry?.cancel();
    if (_identity?.expiresAt case final DateTime expires) {
      _expiry = Timer(expires.difference(DateTime.now()), () {
        _identity = null;
        notifyListeners();
      });
    }
    notifyListeners();
  }

  void expireIfUnauthorized(Object error) {
    if (error is AccountRequestException &&
        error.status == 401 &&
        _identity != null) {
      _expiry?.cancel();
      _identity = null;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    _webSessionGeneration++;
    await _restoring;
    if (_disposed) return;
    await api.signOut();
    if (_disposed) return;
    _expiry?.cancel();
    _restoreStatus = AccountRestoreStatus.idle;
    _identity = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _identity = null;
    _expiry?.cancel();
    socialRevision.dispose();
    cloudSaveRevision.dispose();
    api.close();
    super.dispose();
  }
}
