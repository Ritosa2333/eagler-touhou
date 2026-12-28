import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/favorite_button.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/features/library/presentation/library_metrics.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

const _cardHoverScale = 1.02;

class GameCard extends StatelessWidget {
  const GameCard({
    super.key,
    required this.book,
    required this.game,
    required this.movement,
  });
  final BookState book;
  final Game game;
  final Animation<Offset> movement;

  @override
  Widget build(BuildContext context) => SlideTransition(
    position: movement,
    textDirection: Directionality.of(context),
    child: BookTileHover(builder: _tile),
  );

  Widget _tile(BuildContext context, bool hovered) {
    final theme = Theme.of(context);
    final card = Material(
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
                      // The grid reserves both vertical insets in the caption
                      // height. Centering lets mixed font baselines use that space.
                      padding: const EdgeInsets.symmetric(
                        horizontal: BookCardMetrics.inset,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        spacing: BookCardMetrics.gap,
                        children: [
                          DefaultTextStyle.merge(
                            style: theme.textTheme.bodyMedium?.copyWith(
                              fontSize: BookCardMetrics.titleSize,
                              fontWeight: FontWeight.w600,
                              height: BookCardMetrics.titleHeight,
                            ),
                            child: GameTitleLine(game),
                          ),
                          Text(
                            game.subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodySmall?.copyWith(
                              fontSize: BookCardMetrics.subtitleSize,
                              height: BookCardMetrics.subtitleHeight,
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
    if (MediaQuery.disableAnimationsOf(context)) return card;
    return AnimatedScale(
      scale: hovered ? _cardHoverScale : 1,
      duration: bookMotionDuration,
      curve: Curves.easeOutCubic,
      filterQuality: FilterQuality.medium,
      child: card,
    );
  }
}
