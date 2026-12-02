import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:prism_ui/prism_ui.dart' as prism;

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_selection.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/features/library/presentation/library_search.dart';
import 'package:touhouonline/shared/ui/launcher_motion.dart';

double bookSidebarWidth(BuildContext context) =>
    (MediaQuery.sizeOf(context).width * .24).clamp(248.0, 296.0);

class BookSidebar extends StatelessWidget {
  const BookSidebar({
    super.key,
    required this.book,
    required this.multiplayer,
    this.selection,
    this.available,
    this.selectedGame,
    this.width,
  });
  final BookState book;
  final bool multiplayer;
  final LobbySelection? selection;
  final Set<String>? available;
  final String? selectedGame;
  final double? width;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: book,
    builder: (context, _) => _list(context),
  );

  Widget _list(BuildContext context) {
    final strings = context.strings;
    final groups = multiplayer
        ? BookCategory.multiplayerGroups
        : BookCategory.values;
    final visible = {
      for (final group in groups)
        group: book
            .filter(group, multiplayer: multiplayer, applySearch: true)
            .where((game) => available?.contains(game.id) ?? true)
            .toList(),
    };
    final slots = <Object, Offset>{
      for (final group in groups)
        if (book.expanded.contains(group))
          for (final (index, game) in visible[group]!.indexed)
            (group, game.id): Offset(0, index.toDouble()),
    };
    return BookOrderMotion(
      layout: (multiplayer, book.searchController.text),
      slots: slots,
      builder: (context, movement) => Material(
        color: LauncherBackdrop.tint(
          context,
          BackgroundLayer.category,
          Theme.of(context).colorScheme.surfaceContainerLow,
        ),
        child: SizedBox(
          width: width ?? bookSidebarWidth(context),
          child: ListView(
            key: PageStorageKey(('game sidebar', multiplayer)),
            primary: false,
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: LibrarySearch(book: book),
              ),
              for (final group in groups)
                _BookGroup(
                  key: ValueKey(('sidebar group', group)),
                  expanded: book.expanded.contains(group),
                  headerBuilder: (context, unfold) => BookRowSurface(
                    key: ValueKey(group),
                    selected: selection == null
                        ? book.category == group
                        : group == BookCategory.all && selection!.value.isEmpty,
                    onPressed: () {
                      if (selection case final LobbySelection selected) {
                        if (group == BookCategory.all) {
                          selected.clear();
                        } else {
                          book.toggleExpanded(group);
                        }
                        return;
                      }
                      book.select(group);
                      final root = multiplayer ? '/lobby' : '/';
                      if (GoRouterState.of(context).uri.path != root) {
                        context.go(root);
                      }
                    },
                    child: prism.ListRow(
                      minHeight: 38,
                      minVerticalPadding: 0,
                      horizontalTitleGap: 8,
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        10,
                        0,
                        4,
                        0,
                      ),
                      leading: Icon(group.icon, size: 16),
                      title: Text(
                        group.label(strings, multiplayer: multiplayer),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13),
                      ),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${visible[group]!.length}',
                            key: const ValueKey('category count'),
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w500,
                              fontFeatures: [FontFeature.tabularFigures()],
                            ),
                          ),
                          const SizedBox(width: 4),
                          SizedBox.square(
                            dimension: 34,
                            child: group == BookCategory.all
                                ? null
                                : IconButton(
                                    tooltip: book.expanded.contains(group)
                                        ? strings.collapseGroup(
                                            group.label(strings),
                                          )
                                        : strings.expandGroup(
                                            group.label(strings),
                                          ),
                                    padding: EdgeInsets.zero,
                                    icon: RotationTransition(
                                      turns: unfold.drive(
                                        LauncherMotion.chevronTurns,
                                      ),
                                      child: const Icon(
                                        Icons.expand_more,
                                        size: 18,
                                      ),
                                    ),
                                    onPressed: () => book.toggleExpanded(group),
                                  ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  child: Column(
                    children: [
                      for (final game in visible[group]!)
                        Padding(
                          padding: const EdgeInsetsDirectional.only(start: 18),
                          child: GameRow(
                            key: ValueKey((group, game.id)),
                            dense: true,
                            movement: movement((group, game.id)),
                            book: book,
                            game: game,
                            selected:
                                selection?.value.contains(game.id) ??
                                selectedGame == game.id,
                            toggleSelection: selection == null
                                ? null
                                : () => selection!.toggle(game),
                            open: () {
                              if (selection
                                  case final LobbySelection selected) {
                                selected.showOnly(game);
                              } else {
                                openLibraryGame(context, game.id);
                              }
                            },
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BookGroup extends StatefulWidget {
  const _BookGroup({
    super.key,
    required this.expanded,
    required this.headerBuilder,
    required this.child,
  });

  final bool expanded;
  final Widget Function(BuildContext, Animation<double>) headerBuilder;
  final Widget child;

  @override
  State<_BookGroup> createState() => _BookGroupState();
}

class _BookGroupState extends State<_BookGroup>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    value: widget.expanded ? 1 : 0,
  );
  bool _reduced = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduced = MediaQuery.disableAnimationsOf(context);
    if (_reduced) _controller.value = widget.expanded ? 1 : 0;
  }

  @override
  void didUpdateWidget(_BookGroup oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.expanded == widget.expanded) return;
    LauncherMotion.run(
      _controller,
      open: widget.expanded,
      animate: !_reduced,
    );
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _controller,
    child: RepaintBoundary(child: widget.child),
    builder: (context, child) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        widget.headerBuilder(context, _controller),
        Offstage(
          offstage: _controller.isDismissed,
          child: IgnorePointer(
            ignoring: !widget.expanded,
            child: ExcludeSemantics(
              excluding: !widget.expanded,
              child: ExcludeFocus(
                excluding: !widget.expanded,
                child: TickerMode(
                  enabled: !_controller.isDismissed,
                  child: SizeTransition(
                    sizeFactor: _controller,
                    alignment: Alignment.bottomCenter,
                    child: child,
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }
}
