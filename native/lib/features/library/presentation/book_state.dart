import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/game_favorites.dart';
import 'package:touhouonline/features/library/presentation/game_play_history.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';

enum GameOrder {
  number,
  reverse,
  name;

  String label(LauncherStrings strings) => switch (this) {
    number => strings.sortNumber,
    reverse => strings.sortReverse,
    name => strings.sortName,
  };
}

class BookState extends ChangeNotifier {
  BookState(this.games, this.favorites, {this.history}) {
    favorites.addListener(notifyListeners);
  }
  final List<Game> games;
  final GameFavorites favorites;
  final GamePlayHistory? history;
  final searchController = TextEditingController();
  final expanded = {BookCategory.windows, BookCategory.versus};
  BookCategory category = BookCategory.all;
  GameOrder order = GameOrder.number;
  bool covers = true;

  bool isFavorite(Game game) => favorites.ids.contains(game.id);

  List<Game> get recentGames {
    final byId = {for (final game in games) game.id: game};
    return [
      for (final id in history?.recentIds ?? const <String>[])
        if (byId[id] case final Game game) game,
    ];
  }

  List<Game> filter(
    BookCategory group, {
    bool applySearch = false,
    bool multiplayer = false,
  }) {
    final result = games
        .where(
          (game) =>
              (!multiplayer || game.multiplayer) &&
              (group == BookCategory.all ||
                  (group == BookCategory.favorites
                      ? isFavorite(game)
                      : game.category == group ||
                            (multiplayer &&
                                group == BookCategory.windows &&
                                game.category == BookCategory.spinOff))) &&
              (!applySearch || game.matches(searchController.text)),
        )
        .toList();
    result.sort((a, b) {
      if (group == BookCategory.all && isFavorite(a) != isFavorite(b)) {
        return isFavorite(a) ? -1 : 1;
      }
      if (order == GameOrder.name) return a.nameOrder.compareTo(b.nameOrder);
      final aNumber = double.tryParse(a.number),
          bNumber = double.tryParse(b.number);
      if (aNumber == null) return bNumber == null ? a.id.compareTo(b.id) : 1;
      if (bNumber == null) return -1;
      final comparison = aNumber.compareTo(bNumber);
      return order == GameOrder.reverse ? -comparison : comparison;
    });
    return result;
  }

  void searchChanged(String _) => notifyListeners();

  void select(BookCategory value) {
    if (category == value) return;
    category = value;
    notifyListeners();
  }

  void toggleExpanded(BookCategory value) {
    if (!expanded.remove(value)) expanded.add(value);
    notifyListeners();
  }

  void changeOrder(GameOrder value) {
    if (order == value) return;
    order = value;
    notifyListeners();
  }

  void changeView(bool value) {
    if (covers == value) return;
    covers = value;
    notifyListeners();
  }

  Future<void> toggleFavorite(Game game) => favorites.toggle(game.id);

  @override
  void dispose() {
    favorites.removeListener(notifyListeners);
    searchController.dispose();
    super.dispose();
  }
}
