import 'package:flutter_animate/flutter_animate.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

class FavoriteButton extends StatelessWidget {
  const FavoriteButton({
    super.key,
    required this.book,
    required this.game,
    this.tileHovered = false,
    this.compact = false,
    this.outlined = false,
  });
  final BookState book;
  final Game game;
  final bool tileHovered;
  final bool compact;
  final bool outlined;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: book.favorites,
    builder: (context, _) {
      final active = book.isFavorite(game);
      final button = outlined ? IconButton.outlined : IconButton.new;
      return button(
        tooltip: active
            ? context.strings.removeFavorite(game.title)
            : context.strings.favoriteGame(game.title),
        isSelected: active,
        style: outlined
            ? LauncherControl.style(context)
            : compact
            ? IconButton.styleFrom(
                minimumSize: const Size.square(36),
                fixedSize: const Size.square(36),
                padding: EdgeInsets.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              )
            : null,
        onPressed: () => book.toggleFavorite(game),
        icon: _icon(context, Icons.star_outline_rounded),
        selectedIcon: _icon(
          context,
          Icons.star_rounded,
          outlined ? const Color(0xFFF5D278) : const Color(0xFFD3993D),
        ),
      );
    },
  );

  Widget _icon(BuildContext context, IconData icon, [Color? color]) {
    final child = Icon(icon, color: color, size: compact ? 16 : null);
    if (MediaQuery.disableAnimationsOf(context)) return child;
    return child
        .animate(autoPlay: false, target: tileHovered ? 1 : 0)
        .scaleXY(
          end: 1.08,
          duration: bookMotionDuration,
          curve: Curves.easeOutCubic,
        );
  }
}
