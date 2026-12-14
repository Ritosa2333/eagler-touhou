import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

class LibrarySearch extends StatelessWidget {
  const LibrarySearch({super.key, required this.book, this.toolbar = false});
  final BookState book;
  final bool toolbar;

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final search = SearchBar(
      controller: book.searchController,
      elevation: const WidgetStatePropertyAll(0),
      constraints: BoxConstraints.tightFor(height: toolbar ? 48 : 44),
      shape: toolbar
          ? null
          : WidgetStatePropertyAll(
              RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
                side: BorderSide(color: palette.outlineVariant),
              ),
            ),
      backgroundColor: toolbar
          ? const WidgetStatePropertyAll(Colors.transparent)
          : WidgetStatePropertyAll(palette.surface),
      overlayColor: toolbar
          ? const WidgetStatePropertyAll(Colors.transparent)
          : null,
      padding: toolbar
          ? const WidgetStatePropertyAll(
              EdgeInsetsDirectional.only(start: 12, end: 4),
            )
          : const WidgetStatePropertyAll(
              EdgeInsetsDirectional.only(start: 16, end: 4),
            ),
      textStyle: toolbar
          ? WidgetStatePropertyAll(LauncherControl.label(context))
          : WidgetStatePropertyAll(Theme.of(context).textTheme.bodyMedium),
      hintStyle: WidgetStatePropertyAll(
        (toolbar
                ? LauncherControl.label(context)
                : Theme.of(context).textTheme.bodyMedium!)
            .copyWith(
              color: palette.onSurfaceVariant,
              fontWeight: FontWeight.w400,
            ),
      ),
      leading: toolbar
          ? Icon(LucideIcons.search, size: 16, color: palette.onSurfaceVariant)
          : Icon(LucideIcons.search, size: 20, color: palette.onSurfaceVariant),
      hintText: MediaQuery.sizeOf(context).width <= 360
          ? context.strings.searchGamesShort
          : context.strings.searchGames,
      onChanged: book.searchChanged,
      trailing: [
        if (book.searchController.text.isNotEmpty)
          IconButton(
            tooltip: context.strings.clearSearch,
            icon: const Icon(Icons.close),
            onPressed: () {
              book.searchController.clear();
              book.searchChanged('');
            },
          ),
      ],
    );
    if (!toolbar) return search;
    return Stack(
      alignment: Alignment.center,
      children: [
        PositionedDirectional(
          start: 0,
          end: 0,
          height: 34,
          child: DecoratedBox(
            key: const ValueKey('mobile search fill'),
            decoration: BoxDecoration(
              color: palette.surfaceContainerHigh,
              borderRadius: BorderRadius.circular(17),
            ),
          ),
        ),
        search,
      ],
    );
  }
}
