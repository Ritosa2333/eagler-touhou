import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/game_card.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/features/library/presentation/library_header.dart';
import 'package:touhouonline/features/library/presentation/library_metrics.dart';
import 'package:touhouonline/features/library/presentation/recent_games.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';

class LibraryPage extends StatelessWidget {
  const LibraryPage({super.key, required this.book});
  final BookState book;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([book, book.history]),
    builder: (context, _) => LayoutBuilder(
      builder: (context, constraints) {
        final compact = MediaQuery.sizeOf(context).width <= 780;
        final items = book.filter(book.category, applySearch: true);
        final recent = book.recentGames;
        final padding = EdgeInsets.symmetric(
          horizontal: compact
              ? 16
              : (MediaQuery.sizeOf(context).width * .039).clamp(20.0, 56.0),
        );
        final columnGap = compact ? 10.0 : 16.0;
        final rowGap = compact ? 16.0 : 20.0;
        final columns = compact
            ? 2
            : (constraints.maxWidth / 250).floor().clamp(2, 7).toInt();
        final tileWidth =
            ((constraints.maxWidth -
                        padding.horizontal -
                        (columns - 1) * columnGap) /
                    columns)
                .clamp(1.0, double.infinity);
        final captionHeight = compact
            ? mobileBookCaptionHeight(context, items)
            : bookCardCaptionHeight(context);
        final tileHeight = tileWidth + captionHeight;
        final indices = {
          for (final (index, game) in items.indexed) game.id: index,
        };
        int? findIndex(Key key) =>
            key is ValueKey<String> ? indices[key.value] : null;
        return BookOrderMotion(
          layout: (
            book.category,
            book.covers,
            book.searchController.text,
            columns,
            tileWidth,
          ),
          slots: {
            for (final MapEntry(key: id, value: index) in indices.entries)
              id: book.covers
                  ? Offset(
                      (index % columns) * (1 + columnGap / tileWidth),
                      (index ~/ columns) * (1 + rowGap / tileHeight),
                    )
                  : Offset(0, index.toDouble()),
          },
          builder: (context, movement) => CustomScrollView(
            key: const PageStorageKey('library main content'),
            slivers: [
              if (recent.isNotEmpty)
                SliverPadding(
                  padding: padding.add(
                    EdgeInsets.only(top: 16, bottom: compact ? 10 : 18),
                  ),
                  sliver: SliverToBoxAdapter(
                    child: RecentGames(games: recent, compact: compact),
                  ),
                ),
              SliverPadding(
                padding: padding.add(const EdgeInsets.symmetric(vertical: 16)),
                sliver: SliverToBoxAdapter(
                  child: LibraryHeader(
                    book: book,
                    compact: compact,
                    count: items.length,
                  ),
                ),
              ),
              if (items.isEmpty)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: Center(
                    child: Text(
                      book.category == BookCategory.favorites &&
                              book.searchController.text.isEmpty
                          ? context.strings.emptyFavorites
                          : context.strings.emptySearch,
                    ),
                  ),
                )
              else if (book.covers)
                SliverPadding(
                  padding: padding.add(const EdgeInsets.only(bottom: 16)),
                  sliver: SliverGrid.builder(
                    itemCount: items.length,
                    findChildIndexCallback: findIndex,
                    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: columns,
                      crossAxisSpacing: columnGap,
                      mainAxisSpacing: rowGap,
                      mainAxisExtent: tileHeight,
                    ),
                    itemBuilder: (context, index) {
                      final game = items[index];
                      return GameCard(
                        key: ValueKey(game.id),
                        movement: movement(game.id),
                        book: book,
                        game: game,
                        compact: compact,
                        captionHeight: captionHeight,
                      );
                    },
                  ),
                )
              else
                SliverPadding(
                  padding: padding.add(const EdgeInsets.only(bottom: 16)),
                  sliver: SliverList.builder(
                    itemCount: items.length,
                    findChildIndexCallback: findIndex,
                    itemBuilder: (context, index) {
                      final game = items[index];
                      return GameRow(
                        key: ValueKey(game.id),
                        movement: movement(game.id),
                        book: book,
                        game: game,
                        open: () => openLibraryGame(context, game.id),
                      );
                    },
                  ),
                ),
            ],
          ),
        );
      },
    ),
  );
}
