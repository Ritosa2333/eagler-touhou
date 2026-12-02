import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/favorite_button.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/l10n/strings.dart';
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
    child: Row(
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
        Text(
          game.displayCode,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            fontSize: 11,
            fontWeight: FontWeight.w400,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
            letterSpacing: 0,
          ),
        ),
      ],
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
    this.toggleSelection,
    this.movement = const AlwaysStoppedAnimation(Offset.zero),
  });
  final BookState book;
  final Game game;
  final VoidCallback open;
  final bool selected;
  final bool dense;
  final VoidCallback? toggleSelection;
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
            padding: const EdgeInsetsDirectional.only(end: 36),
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
      if (toggleSelection case final VoidCallback toggle)
        PositionedDirectional(
          start: 2,
          top: 0,
          bottom: 0,
          child: Center(
            widthFactor: 1,
            child: Transform.translate(
              offset: Offset(0, 5 - (dense ? 32 : 40) / 2),
              child: GameSelectionMarker(
                game: game,
                selected: selected,
                onPressed: toggle,
              ),
            ),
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
    return LauncherPressable(
      selected: selected,
      fill: LauncherBackdrop.tint(
        context,
        BackgroundLayer.category,
        selected
            ? colors.surfaceContainerHighest
            : hovered
            ? colors.surfaceContainerHigh
            : Colors.transparent,
      ),
      shape: LauncherShape.sm,
      onPressed: onPressed,
      showsHover: !hovered && !selected,
      child: child,
    );
  }
}

class GameSelectionMarker extends StatelessWidget {
  const GameSelectionMarker({
    super.key,
    required this.game,
    required this.selected,
    required this.onPressed,
  });

  final Game game;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      checked: selected,
      child: IconButton(
        tooltip: context.strings.filterMultiplayerGame(game.title),
        onPressed: onPressed,
        style: IconButton.styleFrom(
          fixedSize: const Size.square(26),
          minimumSize: const Size.square(26),
          padding: EdgeInsets.zero,
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        icon: CircleAvatar(
          radius: 7,
          backgroundColor: colors.surface,
          foregroundColor: selected ? colors.primary : colors.onSurfaceVariant,
          child: Icon(
            selected ? Icons.check_circle : Icons.radio_button_unchecked,
            size: 14,
          ),
        ),
      ),
    );
  }
}
