import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/domain/game.dart';

class GameArtwork extends StatelessWidget {
  const GameArtwork({
    super.key,
    required this.game,
    this.size,
    this.borderRadius = const BorderRadius.all(Radius.circular(12)),
  });
  final Game game;
  final double? size;
  final BorderRadius borderRadius;

  @override
  Widget build(BuildContext context) {
    final fallback = ColoredBox(
      color: Theme.of(context).colorScheme.surfaceContainerHigh,
      child: const Center(child: Icon(Icons.sports_esports_outlined)),
    );
    final artwork = game.artwork;
    return ClipRRect(
      borderRadius: borderRadius,
      child: SizedBox.square(
        dimension: size,
        child: artwork == null
            ? fallback
            : Image.asset(
                'assets/book-covers/$artwork',
                excludeFromSemantics: true,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => fallback,
                frameBuilder: (_, child, frame, _) =>
                    frame == null ? fallback : child,
              ),
      ),
    );
  }
}
