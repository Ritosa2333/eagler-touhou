import 'package:material_ui/material_ui.dart';
import 'package:prism_ui/prism_ui.dart' as prism;

import 'package:touhouonline/shared/ui/launcher_tokens.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

/// A static card surface at the launcher's raised level. The fill still comes
/// from the Prism theme so the room's panel opacity keeps working until that
/// theme bridge is removed.
class LauncherPanel extends StatelessWidget {
  const LauncherPanel({
    super.key,
    required this.child,
    this.padding = EdgeInsets.zero,
    this.shape = LauncherShape.md,
    this.fill,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final OutlinedBorder shape;
  final Color? fill;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final fill =
        this.fill ??
        prism.SurfaceLevel.card.colorOf(prism.Theme.of(context).colorScheme);
    return Material(
      color: fill,
      shape: shape,
      child: DefaultTextStyle(
        style: LauncherTextStyle.subheadline
            .of(context, emphasized: true)
            .copyWith(color: theme.colorScheme.onSurfaceVariant),
        child: IconTheme(
          data: IconTheme.of(context)
              .merge(IconThemeData(color: theme.colorScheme.primary, size: 20)),
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}
