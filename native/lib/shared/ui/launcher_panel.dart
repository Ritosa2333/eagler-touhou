import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_tokens.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

/// A static card surface at the launcher's raised level.
class LauncherPanel extends StatelessWidget {
  const LauncherPanel({
    super.key,
    required this.child,
    required this.fill,
    this.padding = EdgeInsets.zero,
    this.shape = LauncherShape.md,
  });

  final Widget child;
  final Color fill;
  final EdgeInsetsGeometry padding;
  final OutlinedBorder shape;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Material(
      color: fill,
      shape: shape,
      child: DefaultTextStyle(
        style: LauncherTextStyle.subheadline
            .of(context, emphasized: true)
            .copyWith(color: colors.onSurfaceVariant),
        child: IconTheme(
          data: IconTheme.of(context)
              .merge(IconThemeData(color: colors.primary, size: 20)),
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}
