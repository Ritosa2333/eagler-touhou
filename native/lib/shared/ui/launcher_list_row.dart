import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_typography.dart';

/// An inset row with a leading slot, a title and optional subtitle, and a
/// trailing slot. It mirrors the row geometry the launcher used from Prism's
/// `ListRow` at the two sidebar call sites.
class LauncherListRow extends StatelessWidget {
  const LauncherListRow({
    super.key,
    this.leading,
    required this.title,
    this.subtitle,
    this.trailing,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
    this.horizontalTitleGap,
    this.minVerticalPadding,
    this.minHeight,
  });

  final Widget? leading;
  final Widget title;
  final Widget? subtitle;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;
  final double? horizontalTitleGap;
  final double? minVerticalPadding;
  final double? minHeight;

  static const _leadingSlotWidth = 24.0;
  static const _defaultTitleGap = 16.0;
  static const _oneLinePadding = 15.5;
  static const _twoLinePadding = 10.0;
  static const _defaultMinHeight = 44.0;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final gap = horizontalTitleGap ?? _defaultTitleGap;
    final vertical =
        minVerticalPadding ??
        (subtitle == null ? _oneLinePadding : _twoLinePadding);
    final leading = this.leading;
    final trailing = this.trailing;
    final titleStyle = LauncherTextStyle.body
        .of(context)
        .copyWith(color: colors.onSurface);
    final subtitleStyle = LauncherTextStyle.subheadline
        .of(context)
        .copyWith(color: colors.onSurfaceVariant);
    final trailingStyle = LauncherTextStyle.footnote
        .of(context, emphasized: true)
        .copyWith(color: colors.onSurfaceVariant);
    return ConstrainedBox(
      constraints: BoxConstraints(minHeight: minHeight ?? _defaultMinHeight),
      child: Padding(
        padding: padding,
        child: Row(
          spacing: gap,
          children: [
            if (leading != null)
              ConstrainedBox(
                constraints: const BoxConstraints(minWidth: _leadingSlotWidth),
                child: Align(widthFactor: 1, child: leading),
              ),
            Expanded(
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: vertical),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    DefaultTextStyle(style: titleStyle, child: title),
                    if (subtitle case final value?)
                      DefaultTextStyle(style: subtitleStyle, child: value),
                  ],
                ),
              ),
            ),
            if (trailing != null)
              DefaultTextStyle(
                style: trailingStyle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                child: trailing,
              ),
          ],
        ),
      ),
    );
  }
}
