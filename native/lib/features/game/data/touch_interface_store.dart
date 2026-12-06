import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';

/// Launcher UI state is separate from the shared game layout and options.
class TouchInterfaceStore {
  TouchInterfaceStore(this.storage);
  final KeyValueStore storage;
  static const _windows = 'touch-editor-window.v1';
  static const _help = 'touch-help-seen.v1';
  Future<Map<Orientation, Offset>> windows() async {
    final raw = await storage.getString(_windows);
    if (raw == null) return {};
    try {
      final values = jsonDecode(raw);
      if (values is! Map) return {};
      final result = <Orientation, Offset>{};
      for (final orientation in Orientation.values) {
        final point = values[orientation.name];
        if (point is! Map) continue;
        final x = point['x'], y = point['y'];
        if (x is num && y is num && x.isFinite && y.isFinite) {
          result[orientation] = Offset(
            x.toDouble().clamp(0, 1),
            y.toDouble().clamp(0, 1),
          );
        }
      }
      return result;
    } on FormatException {
      return {};
    }
  }

  Future<void> saveWindows(Map<Orientation, Offset> positions) =>
      storage.setString(
        _windows,
        jsonEncode({
          for (final item in positions.entries)
            item.key.name: {'x': item.value.dx, 'y': item.value.dy},
        }),
      );
  Future<bool> shouldShowHelp(bool enabled) async =>
      enabled && await storage.getString(_help) != '1';
  Future<void> markHelpSeen() => storage.setString(_help, '1');
}
