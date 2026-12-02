import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/favorite_button.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

class GameCard extends StatelessWidget {
  const GameCard({
    super.key,
    required this.book,
    required this.game,
    required this.movement,
    required this.compact,
    required this.captionHeight,
  });
  final BookState book;
  final Game game;
  final Animation<Offset> movement;
  final bool compact;
  final double captionHeight;

  @override
  Widget build(BuildContext context) => SlideTransition(
    position: movement,
    textDirection: Directionality.of(context),
    child: BookTileHover(builder: _tile),
  );

  Widget _tile(BuildContext context, bool hovered) =>
      compact ? _mobileTile(context, hovered) : _desktopTile(context, hovered);

  Widget _desktopTile(BuildContext context, bool hovered) {
    final theme = Theme.of(context);
    return Material(
      color: LauncherBackdrop.tint(
        context,
        BackgroundLayer.card,
        theme.colorScheme.surfaceContainerLow,
      ),
      shape: LauncherShape.sm.copyWith(
        side: BorderSide(color: theme.colorScheme.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        fit: StackFit.expand,
        children: [
          InkWell(
            onTap: () => openLibraryGame(context, game.id),
            child: Semantics(
              button: true,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  AspectRatio(
                    aspectRatio: 1,
                    child: GameArtwork(
                      game: game,
                      borderRadius: BorderRadius.zero,
                    ),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        spacing: 5,
                        children: [
                          DefaultTextStyle.merge(
                            style: theme.textTheme.bodyMedium?.copyWith(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                              height: 1.4,
                            ),
                            child: GameTitleLine(game),
                          ),
                          Text(
                            game.subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodySmall?.copyWith(
                              fontSize: 11,
                              height: 1.45,
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          PositionedDirectional(
            top: 8,
            end: 8,
            child: Material(
              color: theme.colorScheme.surfaceContainerLow,
              shape: const CircleBorder(),
              child: FavoriteButton(
                book: book,
                game: game,
                tileHovered: hovered,
                compact: true,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _mobileTile(BuildContext context, bool hovered) => Column(
    children: [
      AspectRatio(
        aspectRatio: 1,
        child: Material(
          shape: LauncherShape.sm,
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => openLibraryGame(context, game.id),
            child: Semantics(
              button: true,
              label: '${game.title} ${game.displayCode}',
              child: GameArtwork(game: game, borderRadius: BorderRadius.zero),
            ),
          ),
        ),
      ),
      DecoratedBox(
        decoration: BoxDecoration(
          color: LauncherBackdrop.active(context)
              ? LauncherBackdrop.tint(
                  context,
                  BackgroundLayer.card,
                  Theme.of(context).colorScheme.surfaceContainerLow,
                )
              : Colors.transparent,
          borderRadius: const BorderRadius.vertical(bottom: Radius.circular(8)),
        ),
        child: SizedBox(
          height: captionHeight,
          child: Row(
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsetsDirectional.only(end: 4),
                  child: Wrap(
                    spacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        game.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: LauncherControl.label(context),
                      ),
                      Text(
                        game.displayCode,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          letterSpacing: 0,
                          color: Theme.of(context).colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              FavoriteButton(book: book, game: game, tileHovered: hovered),
            ],
          ),
        ),
      ),
    ],
  );
}
