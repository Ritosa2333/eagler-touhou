import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/favorite_button.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_list_row.dart';
import 'package:touhouonline/shared/ui/launcher_pressable.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

class GameTitleLine extends StatelessWidget {
  const GameTitleLine(this.game, {super.key, this.style});
  final Game game;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) => Semantics(
    label: '${game.title} ${game.displayCode}',
    excludeSemantics: true,
    child: LayoutBuilder(
      builder: (context, constraints) => Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        spacing: 4,
        children: [
          Flexible(
            child: Text(
              game.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style,
            ),
          ),
          ConstrainedBox(
            constraints: BoxConstraints(
              // Leave at least one glyph for the title at large scales.
              maxWidth:
                  (constraints.maxWidth -
                          4 -
                          MediaQuery.textScalerOf(context).scale(
                            style?.fontSize ??
                                DefaultTextStyle.of(context).style.fontSize ??
                                14,
                          ))
                      .clamp(0.0, double.infinity),
            ),
            child: Text(
              game.displayCode,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 11,
                fontWeight: FontWeight.w400,
                color: Theme.of(context).colorScheme.onSurfaceVariant,
                letterSpacing: 0,
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

class GameRow extends StatelessWidget {
  const GameRow({
    super.key,
    required this.book,
    required this.game,
    required this.open,
    this.selected = false,
    this.dense = false,
    this.showFavorite = true,
    this.movement = const AlwaysStoppedAnimation(Offset.zero),
  });
  final BookState book;
  final Game game;
  final VoidCallback open;
  final bool selected;
  final bool dense;
  final bool showFavorite;
  final Animation<Offset> movement;

  @override
  Widget build(BuildContext context) => SlideTransition(
    position: movement,
    textDirection: Directionality.of(context),
    child: RepaintBoundary(child: BookTileHover(builder: _tile)),
  );

  Widget _tile(BuildContext context, bool hovered) => Stack(
    clipBehavior: Clip.none,
    children: [
      BookRowSurface(
        selected: selected,
        hovered: hovered,
        onPressed: open,
        child: LauncherListRow(
          minHeight: dense ? 0 : 60,
          minVerticalPadding: dense ? 4 : 8,
          horizontalTitleGap: 10,
          padding: const EdgeInsetsDirectional.fromSTEB(10, 0, 10, 0),
          leading: GameArtwork(
            game: game,
            size: dense ? 32 : 40,
            borderRadius: LauncherRadius.xs,
          ),
          title: Padding(
            padding: EdgeInsetsDirectional.only(end: showFavorite ? 36 : 0),
            child: GameTitleLine(
              game,
              style: dense
                  ? const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      height: 1.25,
                    )
                  : null,
            ),
          ),
          subtitle: Text(
            game.subtitle,
            style: LauncherTextStyle.footnote
                .of(context)
                .copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                  fontSize: dense ? 11 : null,
                  height: dense ? 1.25 : null,
                ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ),
      if (showFavorite)
        PositionedDirectional(
          top: 0,
          end: 1,
          child: FavoriteButton(
            book: book,
            game: game,
            tileHovered: hovered,
            compact: true,
          ),
        ),
    ],
  );
}

class BookRowSurface extends StatelessWidget {
  const BookRowSurface({
    super.key,
    required this.selected,
    this.hovered = false,
    required this.onPressed,
    required this.child,
  });

  final bool selected;
  final bool hovered;
  final VoidCallback onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final highlight = colors.surfaceContainerHigh;
    // Keep the highlight RGB at alpha 0. Colors.transparent is black, and
    // Color.lerp would darken the row before the highlight fades in.
    final fill = selected
        ? colors.surfaceContainerHighest
        : hovered
        ? highlight
        : highlight.withValues(alpha: 0);
    return LauncherPressable(
      selected: selected,
      fill: LauncherBackdrop.tint(context, BackgroundLayer.category, fill),
      shape: LauncherShape.sm,
      onPressed: onPressed,
      showsHover: !hovered && !selected,
      child: child,
    );
  }
}
