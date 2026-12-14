import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/native_game_session.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

enum _Response { dismiss, settings }

/// Check the system ceiling once on launch and on return from settings.
class RefreshRateReminder {
  RefreshRateReminder(this._root, this._storage) {
    _lifecycle = AppLifecycleListener(onResume: _check);
    WidgetsBinding.instance.addPostFrameCallback((_) => _check());
  }

  static const _dismissed = 'android.refresh-rate-notice.dismissed';
  final GlobalKey<NavigatorState> _root;
  final KeyValueStore _storage;
  late final AppLifecycleListener _lifecycle;
  (int, int)? _last;
  DialogRoute<_Response>? _dialog;

  void dispose() => _lifecycle.dispose();

  Future<void> _check() async {
    try {
      if (await _storage.getBool(_dismissed) == true) return;
      final rates = await NativeGameSession.refreshLimit();
      final navigator = _root.currentState;
      if (navigator == null || rates == _last) return;
      _last = rates;
      final previous = _dialog;
      if (previous != null && previous.isActive) {
        navigator.removeRoute(previous);
      }
      if (rates == null) return;
      final context = navigator.context;
      if (!context.mounted) return;
      final route = DialogRoute<_Response>(
        context: context,
        animationStyle: LauncherControl.overlayMotion(context),
        builder: (dialog) {
          final strings = dialog.strings;
          return AlertDialog(
            title: Text(strings.refreshLimitTitle),
            content: Text(strings.refreshLimitNotice(rates.$1, rates.$2)),
            actions: [
              TextButton(
                onPressed: () => navigator.pop(_Response.dismiss),
                child: Text(strings.dismissRefreshNotice),
              ),
              TextButton(
                onPressed: () => navigator.pop(),
                child: Text(strings.close),
              ),
              FilledButton(
                onPressed: () => navigator.pop(_Response.settings),
                child: Text(strings.openDisplaySettings),
              ),
            ],
          );
        },
      );
      _dialog = route;
      final choice = await navigator.push(route);
      if (_dialog != route) return;
      _dialog = null;
      if (choice == _Response.dismiss) {
        await _storage.setBool(_dismissed, true);
      } else if (choice == _Response.settings) {
        await NativeGameSession.openDisplaySettings();
      }
    } on MissingPluginException {
      // No Android game bridge in previews.
    } on PlatformException {
      // Some devices restrict access to display settings.
    }
  }
}
