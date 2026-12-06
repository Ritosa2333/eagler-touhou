import 'package:flutter/foundation.dart';

import 'package:touhouonline/shared/domain/game.dart';

class LobbySelection extends ValueNotifier<Set<String>> {
  LobbySelection() : super(const {});

  bool includes(Game game) => value.isEmpty || value.contains(game.id);

  void showOnly(Game game) => _set({game.id});
  void clear() => _set({});

  void toggle(Game game) {
    final next = {...value};
    if (!next.remove(game.id)) next.add(game.id);
    _set(next);
  }

  void _set(Set<String> games) {
    if (!setEquals(value, games)) value = Set.unmodifiable(games);
  }
}
