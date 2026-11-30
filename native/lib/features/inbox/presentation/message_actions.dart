import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_preview.dart';
import 'package:touhouonline/features/inbox/presentation/message_section.dart';
import 'package:touhouonline/l10n/strings.dart';

class MessageActions extends StatelessWidget {
  const MessageActions({
    super.key,
    required this.highlights,
    this.showPreviews = false,
    this.onOpenSection,
  });

  final MessageHighlights highlights;
  final bool showPreviews;
  final ValueChanged<MessageSection>? onOpenSection;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: highlights,
    builder: (context, _) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final section in MessageSection.values)
          MessageEntryButton(
            section: section,
            highlights: highlights,
            showPreview: showPreviews,
            onOpenSection: onOpenSection,
          ),
      ],
    ),
  );
}

class MessageEntryButton extends StatefulWidget {
  const MessageEntryButton({
    super.key,
    required this.section,
    required this.highlights,
    required this.showPreview,
    this.onOpenSection,
  });

  final MessageSection section;
  final MessageHighlights highlights;
  final bool showPreview;
  final ValueChanged<MessageSection>? onOpenSection;

  @override
  State<MessageEntryButton> createState() => _MessageEntryButtonState();
}

class _MessageEntryButtonState extends State<MessageEntryButton> {
  final _focus = FocusNode();
  final _menu = MenuController();

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  Widget _button(BuildContext context, VoidCallback open) {
    final strings = context.strings;
    final section = widget.section;
    final label = section.label(strings);
    final count = section.unread(widget.highlights);
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      label: count > 0 ? strings.messageUnread(count) : null,
      child: IconButton(
        focusNode: _focus,
        tooltip: label,
        onPressed: open,
        icon: ExcludeSemantics(
          child: Badge.count(
            key: ValueKey((section.path, 'unread')),
            count: count,
            isLabelVisible: count > 0,
            backgroundColor: colors.primary,
            textColor: colors.onPrimary,
            smallSize: 6,
            largeSize: 14,
            textStyle: const TextStyle(fontSize: 9),
            offset: const Offset(7, -4),
            child: Icon(section.icon, size: 18),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final section = widget.section;
    void openPage() {
      final open = widget.onOpenSection;
      if (open == null) {
        context.push(section.path);
      } else {
        open(section);
      }
    }

    if (!widget.showPreview) return _button(context, openPage);

    final colors = Theme.of(context).colorScheme;
    const previewWidth = 392.0;
    final size = MediaQuery.sizeOf(context);
    return MenuAnchor(
      controller: _menu,
      childFocusNode: _focus,
      useRootOverlay: true,
      crossAxisUnconstrained: false,
      animated: !MediaQuery.disableAnimationsOf(context),
      alignmentOffset: const Offset(-previewWidth, 7),
      reservedPadding: const EdgeInsets.all(12),
      clipBehavior: Clip.antiAlias,
      style: MenuStyle(
        alignment: AlignmentDirectional.bottomEnd,
        minimumSize: const WidgetStatePropertyAll(Size(previewWidth, 0)),
        maximumSize: WidgetStatePropertyAll(
          Size(previewWidth, (size.height - 60).clamp(80, 500).toDouble()),
        ),
        padding: const WidgetStatePropertyAll(EdgeInsets.zero),
        backgroundColor: WidgetStatePropertyAll(colors.surfaceContainer),
        elevation: const WidgetStatePropertyAll(3),
        surfaceTintColor: const WidgetStatePropertyAll(Colors.transparent),
        shape: WidgetStatePropertyAll(
          RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: BorderSide(color: colors.outlineVariant),
          ),
        ),
      ),
      menuChildren: [
        SizedBox(
          key: ValueKey((section.path, 'preview')),
          width: previewWidth,
          child: MessagePreview(
            section: section,
            highlights: widget.highlights,
            isOpen: () => _menu.isOpen,
            viewAll: () {
              _menu.close();
              openPage();
            },
          ),
        ),
      ],
      builder: (context, menu, _) =>
          _button(context, () => menu.isOpen ? menu.close() : menu.open()),
    );
  }
}
