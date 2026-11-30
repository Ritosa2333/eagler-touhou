import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

class CategoryRail extends StatelessWidget {
  const CategoryRail({super.key, required this.book, this.multiplayer = false});
  final BookState book;
  final bool multiplayer;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    key: const PageStorageKey('library category rail'),
    primary: false,
    scrollDirection: Axis.horizontal,
    child: Row(
      spacing: 8,
      children: [
        for (final group in BookCategory.values)
          if (group == BookCategory.all ||
              group == BookCategory.favorites ||
              book.filter(group, multiplayer: multiplayer).isNotEmpty)
            _category(context, group),
      ],
    ),
  );

  Widget _category(BuildContext context, BookCategory group) {
    final colors = Theme.of(context).colorScheme;
    final selected = book.category == group;
    return ChoiceChip(
      avatar: Icon(
        group.icon,
        size: LauncherControl.iconSize,
        color: selected ? colors.primary : colors.onSurfaceVariant,
      ),
      labelStyle: LauncherControl.label(
        context,
      ).copyWith(color: selected ? colors.onSurface : colors.onSurfaceVariant),
      selectedColor: colors.surfaceContainerHighest,
      backgroundColor: colors.surfaceContainerLow,
      side: BorderSide.none,
      showCheckmark: false,
      label: Text.rich(
        TextSpan(
          text: group.label(context.strings),
          children: [
            if (selected)
              TextSpan(
                text:
                    ' ${book.filter(group, applySearch: true, multiplayer: multiplayer).length}',
                style: TextStyle(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w400,
                ),
              ),
          ],
        ),
      ),
      selected: selected,
      onSelected: (_) => book.select(group),
    );
  }
}
