import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';

const _actionHeight = 36.0;
const _actionPadding = 18.0;
const _actionLeastPadding = 4.0;

/// Room panel footer. Both actions and the room count stay on one line: the
/// action padding narrows first, then wide actions become icons.
class LobbyRoomActions extends StatelessWidget {
  const LobbyRoomActions({
    super.key,
    required this.create,
    required this.join,
    required this.count,
    required this.compact,
  });

  final VoidCallback? create;
  final VoidCallback? join;
  final String? count;
  final bool compact;

  /// Height of this footer inside a panel [width] wide, padding included.
  static double height(
    BuildContext context, {
    required bool compact,
    required double width,
    required String? count,
  }) =>
      32 +
      _layout(
        context,
        compact: compact,
        width: width - 32,
        count: count,
      ).height;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(16),
    child: LayoutBuilder(
      builder: (context, row) {
        final actions = _layout(
          context,
          compact: compact,
          width: row.maxWidth,
          count: count,
        );
        return Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            LobbyTool(
              icon: Icons.add,
              label: context.strings.createRoom,
              compact: actions.compact,
              filled: true,
              height: _actionHeight,
              horizontalPadding: actions.padding,
              onPressed: create,
            ),
            const SizedBox(width: 8),
            LobbyTool(
              icon: Icons.key_outlined,
              label: context.strings.roomByCode,
              compact: actions.compact,
              height: _actionHeight,
              horizontalPadding: actions.padding,
              onPressed: join,
            ),
            if (count case final count?) ...[
              const SizedBox(width: 8),
              Flexible(
                child: Align(
                  alignment: AlignmentDirectional.centerEnd,
                  child: Text(
                    count,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ),
              ),
            ],
          ],
        );
      },
    ),
  );
}

({bool compact, double padding, double height}) _layout(
  BuildContext context, {
  required bool compact,
  required double width,
  required String? count,
}) {
  final theme = Theme.of(context);
  final scaler = MediaQuery.textScalerOf(context);
  double measure(String text, TextStyle? style) => TextPainter.computeWidth(
    text: TextSpan(text: text, style: style),
    textDirection: Directionality.of(context),
    textScaler: scaler,
    maxLines: 1,
  );
  final gaps = 8.0 + (count == null ? 0 : 8);
  final countWidth = count == null
      ? 0
      : measure(count, theme.textTheme.labelSmall);
  final icon = theme.iconButtonTheme.style?.iconSize?.resolve({}) ?? 24;
  var content = 2 * icon;
  var height = _actionHeight;
  if (!compact) {
    final strings = context.strings;
    final wideIcon = theme.filledButtonTheme.style?.iconSize?.resolve({}) ?? 24;
    final label = theme.filledButtonTheme.style?.textStyle?.resolve({});
    content =
        2 * (wideIcon + 8) +
        measure(strings.createRoom, label) +
        measure(strings.roomByCode, label);
    if (content + gaps + countWidth + 4 * _actionLeastPadding > width) {
      compact = true;
      content = 2 * icon;
    } else {
      final style = label ?? theme.textTheme.labelLarge!;
      height = math.max(
        height,
        scaler.scale(style.fontSize ?? 14) * (style.height ?? 1),
      );
    }
  }
  final padding = ((width - content - gaps - countWidth) / 4).clamp(
    _actionLeastPadding,
    _actionPadding,
  );
  return (compact: compact, padding: padding, height: height);
}

class LobbyTool extends StatelessWidget {
  const LobbyTool({
    super.key,
    required this.icon,
    required this.label,
    required this.compact,
    required this.onPressed,
    this.filled = false,
    this.outlined = true,
    this.horizontalPadding,
    this.height = 44,
  });

  final IconData icon;
  final String label;
  final bool compact;
  final VoidCallback? onPressed;
  final bool filled;
  final bool outlined;
  final double? horizontalPadding;
  final double height;

  @override
  Widget build(BuildContext context) {
    final padding = horizontalPadding == null
        ? null
        : EdgeInsets.symmetric(horizontal: horizontalPadding!);
    if (compact) {
      final style = IconButton.styleFrom(
        minimumSize: Size(height, height),
        fixedSize: padding == null ? Size.square(height) : null,
        padding: padding ?? (outlined ? null : EdgeInsets.zero),
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        visualDensity: VisualDensity.standard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      );
      final button = filled
          ? IconButton.filled
          : outlined
          ? IconButton.outlined
          : IconButton.new;
      return button(
        tooltip: label,
        onPressed: onPressed,
        style: style,
        icon: Icon(icon),
      );
    }
    final wide = padding == null
        ? null
        : ButtonStyle(
            padding: WidgetStatePropertyAll(padding),
            minimumSize: WidgetStatePropertyAll(Size(0, height)),
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          );
    return filled
        ? FilledButton.icon(
            onPressed: onPressed,
            icon: Icon(icon),
            label: Text(label),
            style: wide,
          )
        : OutlinedButton.icon(
            onPressed: onPressed,
            icon: Icon(icon),
            label: Text(label),
            style: wide,
          );
  }
}
