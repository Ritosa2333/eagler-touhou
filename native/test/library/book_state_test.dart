import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/game_favorites.dart';
import 'package:touhouonline/features/library/presentation/game_play_history.dart';
import 'package:touhouonline/shared/domain/game.dart';

Game _game(
  String id,
  String number,
  BookCategory category, {
  int nameOrder = 0,
  bool multiplayer = false,
  String title = '',
}) => Game(
  id: id,
  number: number,
  title: title.isEmpty ? id : title,
  subtitle: 'subtitle $id',
  category: category,
  nameOrder: nameOrder,
  multiplayer: multiplayer,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late KeyValueStore storage;
  late BookState book;

  final games = [
    _game('th06', '6', BookCategory.windows, nameOrder: 3),
    _game('th07', '7', BookCategory.windows, nameOrder: 1, multiplayer: true),
    _game('th09', '9', BookCategory.versus, nameOrder: 2, multiplayer: true),
    _game('th105', '10.5', BookCategory.fighting, nameOrder: 0),
  ];

  setUp(() async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    storage = KeyValueStore();
    book = BookState(
      games,
      await GameFavorites.load(storage),
      history: await GamePlayHistory.load(storage),
    );
  });

  tearDown(() => book.dispose());

  test('filters by category, search text and multiplayer support', () {
    expect(book.filter(BookCategory.all).map((g) => g.id), [
      'th06',
      'th07',
      'th09',
      'th105',
    ]);
    expect(book.filter(BookCategory.windows).map((g) => g.id), [
      'th06',
      'th07',
    ]);
    expect(book.filter(BookCategory.all, multiplayer: true).map((g) => g.id), [
      'th07',
      'th09',
    ]);

    book.searchController.text = 'TH09';
    expect(book.filter(BookCategory.all, applySearch: true).map((g) => g.id), [
      'th09',
    ]);
    expect(book.filter(BookCategory.all).length, 4);
  });

  test('orders by number, reverse number and name', () {
    expect(book.filter(BookCategory.all).map((g) => g.id), [
      'th06',
      'th07',
      'th09',
      'th105',
    ]);

    book.changeOrder(GameOrder.reverse);
    expect(book.filter(BookCategory.all).map((g) => g.id), [
      'th105',
      'th09',
      'th07',
      'th06',
    ]);

    book.changeOrder(GameOrder.name);
    expect(book.filter(BookCategory.all).map((g) => g.id), [
      'th105',
      'th07',
      'th09',
      'th06',
    ]);
  });

  test('favorites lead the full list and persist across loads', () async {
    var notified = 0;
    book.addListener(() => notified++);

    await book.toggleFavorite(games[2]);

    expect(book.isFavorite(games[2]), isTrue);
    expect(notified, greaterThan(0));
    expect(book.filter(BookCategory.all).first.id, 'th09');
    expect(book.filter(BookCategory.favorites).map((g) => g.id), ['th09']);

    final reloaded = await GameFavorites.load(storage);
    expect(reloaded.ids, {'th09'});

    await book.toggleFavorite(games[2]);
    expect(book.filter(BookCategory.favorites), isEmpty);
  });

  test('selection and expansion changes notify only on change', () {
    var notified = 0;
    book.addListener(() => notified++);

    book.select(BookCategory.all);
    book.changeView(true);
    book.changeOrder(GameOrder.number);
    expect(notified, 0);

    book.select(BookCategory.versus);
    book.toggleExpanded(BookCategory.windows);
    book.changeView(false);
    expect(notified, 3);
    expect(book.expanded, isNot(contains(BookCategory.windows)));
  });

  test('recent games follow the play history and skip unknown ids', () async {
    await book.history!.record('th07', playedAt: DateTime.utc(2026, 11, 29));
    await book.history!.record(
      'unknown',
      playedAt: DateTime.utc(2026, 11, 29, 1),
    );
    await book.history!.record('th06', playedAt: DateTime.utc(2026, 11, 29, 2));

    expect(book.recentGames.map((g) => g.id), ['th06', 'th07']);
  });
}
