import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/book_section_title.dart';
import 'package:touhouonline/features/library/presentation/book_state.dart';
import 'package:touhouonline/features/library/presentation/category_rail.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

class LibraryHeader extends StatelessWidget {
  const LibraryHeader({
    super.key,
    required this.book,
    required this.compact,
    required this.count,
  });
  final BookState book;
  final bool compact;
  final int count;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final strings = context.strings;
    final category = book.category.label(strings);
    final total = strings.gameCount(count);
    final countStyle = theme.textTheme.labelSmall?.copyWith(
      letterSpacing: 0,
      color: theme.colorScheme.onSurfaceVariant,
    );
    final title = Row(
      spacing: 8,
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Flexible(child: BookSectionTitle(category)),
        Text(total, style: countStyle),
      ],
    );
    LauncherSegments<bool> mode(bool showLabels) => LauncherSegments<bool>(
      key: const ValueKey('library view control'),
      segments: [
        ButtonSegment(
          value: true,
          icon: const Icon(LucideIcons.layoutGrid),
          label: showLabels ? Text(strings.coverView) : null,
          tooltip: showLabels ? null : strings.coverView,
        ),
        ButtonSegment(
          value: false,
          icon: const Icon(LucideIcons.list),
          label: showLabels ? Text(strings.listView) : null,
          tooltip: showLabels ? null : strings.listView,
        ),
      ],
      value: book.covers,
      onChanged: book.changeView,
    );
    final sort = LauncherSelect<GameOrder>(
      key: const ValueKey('library sort control'),
      label: book.order.label(strings),
      value: book.order,
      expand: true,
      labels: {
        for (final order in GameOrder.values) order: order.label(strings),
      },
      onChanged: (value) {
        if (value != null) book.changeOrder(value);
      },
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        double measure(String label) =>
            LauncherControl.labelWidth(context, label);

        final coverWidth = measure(strings.coverView);
        final listWidth = measure(strings.listView);
        final viewWidth =
            2 * (coverWidth > listWidth ? coverWidth : listWidth) + 92;
        final sortLabelWidth =
            GameOrder.values
                .map((order) => measure(order.label(strings)))
                .reduce((a, b) => a > b ? a : b) +
            44;

        final width = constraints.maxWidth;
        final sortWidth = sortLabelWidth.clamp(
          120.0,
          (width * .4).clamp(120.0, 224.0),
        );
        double textWidth(String text, TextStyle? style) =>
            TextPainter.computeWidth(
              text: TextSpan(text: text, style: style),
              textDirection: Directionality.of(context),
              textScaler: MediaQuery.textScalerOf(context),
              maxLines: 1,
            ).ceilToDouble();
        final titleWidth =
            textWidth(category, BookSectionTitle.styleOf(context)) +
            8 +
            textWidth(total, countStyle);
        // Keep the section heading together when the view and sort
        // controls would otherwise leave it only a few letters per line.
        final controlsWidth = width - sortWidth - titleWidth - 24;
        if (compact || controlsWidth < 128) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 10,
            children: [
              title,
              if (compact) CategoryRail(book: book),
              Row(
                spacing: 8,
                children: [
                  mode(width >= viewWidth + sortLabelWidth + 8),
                  Expanded(child: sort),
                ],
              ),
            ],
          );
        }

        return Row(
          spacing: 12,
          children: [
            Expanded(child: title),
            mode(controlsWidth >= viewWidth),
            SizedBox(width: sortWidth, child: sort),
          ],
        );
      },
    );
  }
}
