import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_pressable.dart';
import 'package:touhouonline/shared/ui/launcher_tokens.dart';

class MessageSidebar extends StatelessWidget {
  const MessageSidebar({
    super.key,
    required this.tabs,
    required this.highlights,
    required this.onBack,
  });

  final TabController tabs;
  final MessageHighlights highlights;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final theme = Theme.of(context);
    final palette = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        border: BorderDirectional(
          end: BorderSide(color: palette.outlineVariant),
        ),
      ),
      child: Padding(
        padding: const EdgeInsetsDirectional.only(end: 29),
        child: ListView(
          primary: false,
          padding: EdgeInsets.zero,
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 10, bottom: 12),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 35),
                child: Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: Text(
                          strings.messageCenter,
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontSize: 21,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      iconSize: 17,
                      tooltip: MaterialLocalizations.of(context)
                          .backButtonTooltip,
                      visualDensity: VisualDensity.compact,
                      onPressed: onBack,
                      icon: const Icon(Icons.arrow_back),
                    ),
                  ],
                ),
              ),
            ),
            ListenableBuilder(
              listenable: Listenable.merge([tabs, highlights]),
              builder: (context, _) => Column(
                spacing: 4,
                children: [
                  for (final section in MessageSection.values)
                    MessageSidebarRow(
                      section: section,
                      selected: section.index == tabs.index,
                      unread: section.unread(highlights),
                      onPressed: () => tabs.index = section.index,
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class MessageSidebarRow extends StatelessWidget {
  const MessageSidebarRow({
    super.key,
    required this.section,
    required this.selected,
    required this.unread,
    required this.onPressed,
  });

  final MessageSection section;
  final bool selected;
  final int unread;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final color = selected ? palette.primary : palette.onSurfaceVariant;
    final strings = context.strings;
    final label = section.label(strings);
    return Tooltip(
      message: label,
      excludeFromSemantics: true,
      child: LauncherPressable(
        selected: selected,
        key: ValueKey((section.path, 'sidebar')),
        onPressed: onPressed,
        fill: selected ? palette.surfaceContainerHigh : Colors.transparent,
        shape: LauncherShape.sm,
        showsHover: !selected,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 42),
            child: Row(
              spacing: 8,
              children: [
                Icon(section.icon, size: 17, color: color),
                Expanded(
                  child: Text(
                    label,
                    overflow: TextOverflow.ellipsis,
                    maxLines: 1,
                    style: TextStyle(
                      color: color,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ),
                SectionBadge(count: unread),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class SectionBadge extends StatelessWidget {
  const SectionBadge({super.key, required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    if (count <= 0) return const SizedBox.shrink();
    final primary = Theme.of(context).colorScheme.primary;
    return Padding(
      padding: const EdgeInsetsDirectional.only(start: 6),
      child: Semantics(
        label: context.strings.messageUnread(count),
        excludeSemantics: true,
        child: Badge.count(
          count: count,
          backgroundColor: primary.withValues(alpha: .16),
          textColor: primary,
        ),
      ),
    );
  }
}
