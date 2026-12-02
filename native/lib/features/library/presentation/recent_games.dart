import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/book_section_title.dart';
import 'package:touhouonline/features/library/presentation/game_artwork.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/features/library/presentation/library_metrics.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

class RecentGames extends StatelessWidget {
  const RecentGames({super.key, required this.games, required this.compact});

  final List<Game> games;
  final bool compact;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: compact ? 16 : 14,
    children: [
      Semantics(
        header: true,
        child: BookSectionTitle(context.strings.recentGames),
      ),
      LayoutBuilder(
        builder: (context, constraints) {
          final width = compact
              ? ((constraints.maxWidth - 36) / 4).clamp(1.0, double.infinity)
              : 230.0;
          return SizedBox(
            height: compact ? width : recentBookHeight(context, games),
            child: ListView.separated(
              key: const PageStorageKey('recently played games'),
              primary: false,
              scrollDirection: Axis.horizontal,
              itemCount: games.length,
              separatorBuilder: (_, _) => SizedBox(width: compact ? 12 : 8),
              itemBuilder: (context, index) {
                final game = games[index];
                final cover = GameArtwork(
                  game: game,
                  size: compact ? null : 56,
                  borderRadius: LauncherRadius.xs,
                );
                return SizedBox(
                  key: ValueKey(game.id),
                  width: width,
                  child: Material(
                    type: MaterialType.transparency,
                    borderRadius: BorderRadius.circular(8),
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: () => openLibraryGame(context, game.id),
                      child: Semantics(
                        button: true,
                        child: compact
                            ? Semantics(
                                label: '${game.title} ${game.displayCode}',
                                child: cover,
                              )
                            : Padding(
                                padding: const EdgeInsets.all(6),
                                child: Row(
                                  spacing: 10,
                                  children: [
                                    cover,
                                    Expanded(
                                      child: Column(
                                        mainAxisAlignment:
                                            MainAxisAlignment.center,
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          GameTitleLine(
                                            game,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w500,
                                              height: 1.25,
                                            ),
                                          ),
                                          Text(
                                            game.subtitle,
                                            style: Theme.of(context)
                                                .textTheme
                                                .bodySmall
                                                ?.copyWith(
                                                  fontSize: 11,
                                                  height: 1.45,
                                                ),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                      ),
                    ),
                  ),
                );
              },
            ),
          );
        },
      ),
    ],
  );
}
