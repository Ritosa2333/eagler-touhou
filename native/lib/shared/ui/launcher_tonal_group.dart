import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_tokens.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

/// A capsule that groups compact actions, such as the room's link, settings,
/// and timing buttons. It replaces Prism's TonalButtonGroup.
class LauncherTonalGroup extends StatelessWidget {
  const LauncherTonalGroup({
    super.key,
    required this.children,
    this.size = 44,
    this.iconSize = 24,
  });

  final List<Widget> children;
  final double size;
  final double iconSize;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final fill = colors.brightness == Brightness.dark
        ? colors.surfaceContainer
        : colors.surfaceBright;
    final style = ButtonStyle(
      minimumSize: WidgetStatePropertyAll(Size(size, size)),
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(horizontal: 10),
      ),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      backgroundColor: const WidgetStatePropertyAll(Colors.transparent),
      foregroundColor: WidgetStatePropertyAll(colors.onSurface),
      overlayColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.pressed)
            ? colors.onSurface.withValues(alpha: .08)
            : null,
      ),
      shape: const WidgetStatePropertyAll(LauncherShape.full),
      iconSize: WidgetStatePropertyAll(iconSize),
      textStyle: WidgetStatePropertyAll(
        LauncherTextStyle.subheadline.of(context),
      ),
    );
    return Material(
      color: fill,
      shape: LauncherShape.full,
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: size),
        child: IconButtonTheme(
          data: IconButtonThemeData(style: style),
          child: TextButtonTheme(
            data: TextButtonThemeData(style: style),
            child: DefaultTextStyle(
              style: LauncherTextStyle.subheadline
                  .of(context)
                  .copyWith(color: colors.onSurface),
              child: Row(mainAxisSize: MainAxisSize.min, children: children),
            ),
          ),
        ),
      ),
    );
  }
}
