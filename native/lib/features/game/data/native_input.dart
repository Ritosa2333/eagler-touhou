import 'dart:convert';

import 'package:flutter/widgets.dart' show Orientation;
import 'package:touhouonline/features/game/data/gamepad_preferences.dart';
import 'package:touhouonline/features/game/data/keyboard_layouts.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

// Bit order used by the shared ApplyGamepadVirtualKeys and the Web launcher.
const _actions = [
  'shoot',
  'bomb',
  'focus',
  'pause',
  'up',
  'down',
  'left',
  'right',
  'skip',
  'confirm',
  'action',
  'restart',
];

// SDL scancodes for these keys are the usages on USB keyboard page 7.
final _scans = {
  for (final entry in keyboardCodes.entries)
    if (entry.key >> 16 == 7) entry.value: entry.key & 0xffff,
};

/// Only pass active bindings to the game. Two seats can share a keyboard,
/// and a diagonal such as R in th09 sets two direction bits on the same seat.
String nativeKeyboardBindings(
  Map<String, String> aliases,
  LocalDuelPreferences? duel,
) {
  final local = duel != null && duel.enabled;
  final seats = [<String, int>{}, <String, int>{}];
  if (local) {
    for (final (seat, player) in duel.players.indexed) {
      if (player.gamepad) continue;
      for (final (index, action) in _actions.indexed) {
        for (final code in player.bindings[action] ?? const <String>[]) {
          seats[seat][code] = (seats[seat][code] ?? 0) | (1 << index);
        }
      }
    }
  }
  final rows = <String>[];
  for (final code in {...aliases.keys, ...seats[0].keys, ...seats[1].keys}) {
    final source = _scans[code];
    if (source == null) continue;
    final p1 = seats[0][code] ?? 0, p2 = seats[1][code] ?? 0;
    final target = p1 != 0 || p2 != 0 ? 0 : _scans[aliases[code]];
    if (target != null && source != target) rows.add('$source $target $p1 $p2');
  }
  return [local ? 1 : 0, rows.length, ...rows].join(' ');
}

// An empty list leaves SDL in charge. A blank seat in a managed configuration
// is neutral, including when a controller was unplugged or has not been chosen.
List<String> nativeGamepadBindings(
  PadMappings mappings,
  LocalDuelPreferences? duel,
) {
  if (duel != null && duel.enabled) {
    return [
      for (final player in duel.players)
        player.gamepad ? _pad(mappings, player.controller) : '',
    ];
  }
  if (!mappings.enabled) return const [];
  return [_pad(mappings, mappings.selected), ''];
}

String _pad(PadMappings mappings, String device) {
  final separator = device.lastIndexOf('#');
  if (separator <= 0) return '';
  final ordinal = int.tryParse(device.substring(separator + 1));
  if (ordinal == null || ordinal < 0) return '';
  try {
    final identity = jsonDecode(device.substring(0, separator));
    if (identity case [int? vendor, int? product, String name]) {
      final profile = mappings.profiles[device] ?? mappings.defaults;
      final controls = <String>[];
      for (final (action, key) in _actions.indexed) {
        for (final control in profile.bindings[key] ?? const <PadControl>[]) {
          controls.add('$action ${control.index} ${control.direction}');
        }
      }
      return [
        vendor ?? 0,
        product ?? 0,
        ordinal,
        (profile.threshold * 32767).round(),
        controls.length,
        ...controls,
        name.replaceAll(RegExp(r'[\x00\r\n]'), ''),
      ].join(' ');
    }
  } on FormatException {
    // Old or damaged identities must not silently claim a different device.
  }
  return '';
}

extension NativeTouchConfiguration on TouchConfiguration {
  Map<String, Object> runtimeConfig({
    required String game,
    required Map<String, Object> preferences,
    required bool useGlobalSettings,
    required String locale,
    required double density,
    required bool fireEnabled,
  }) => {
    'schema': 'eagler-touhou/native-touch/1',
    'fireEnabled': fireEnabled,
    'useGlobalSettings': useGlobalSettings,
    if (catalog.functionKeys[game] case final Map action) 'functionKey': action,
    'enabled': preferences['touchEnabled'] == true,
    'magnifierEnabled': preferences['magnifierEnabled'] == true,
    'locale': locale.startsWith('ja')
        ? 2
        : locale.startsWith('en')
        ? 1
        : 0,
    'density': density,
    'options': options.toJson(),
    'profiles': {
      for (final direction in Orientation.values)
        direction.name: _profile(direction),
    },
  };

  Map<String, Object> _profile(Orientation direction) {
    final template = templates[direction]!;
    final profile = layouts[direction] ?? template.defaultProfile;
    return {
      'custom': layouts.containsKey(direction),
      'viewport': {'x': profile.viewportX},
      'controls': {
        for (final entry in profile.controls.entries)
          entry.key.name: {
            'x': entry.value.position.dx,
            'y': entry.value.position.dy,
            'scale': entry.value.scale,
            'priority': entry.value.priority,
            'width': template.controlSizes[entry.key]!.width,
            'height': template.controlSizes[entry.key]!.height,
          },
      },
    };
  }
}
