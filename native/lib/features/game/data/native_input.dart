import 'package:touhouonline/features/game/data/keyboard_layouts.dart';
import 'package:touhouonline/features/game/data/local_duel_preferences.dart';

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
