import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/ui/launcher_typography.dart';

/// A page bar with an optional leading slot, a title, and trailing actions.
/// It keeps the room's compact toolbar geometry without Prism's AppBar.
class LauncherAppBar extends StatelessWidget {
  const LauncherAppBar({
    super.key,
    this.leading,
    this.leadingWidth = 60,
    required this.title,
    this.titleSpacing = 16,
    this.titleTextStyle,
    this.actions = const [],
    this.toolbarHeight = 56,
  });

  final Widget? leading;
  final double leadingWidth;
  final Widget title;
  final double titleSpacing;
  final TextStyle? titleTextStyle;
  final List<Widget> actions;
  final double toolbarHeight;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final overlay = theme.brightness == Brightness.dark
        ? SystemUiOverlayStyle.light
        : SystemUiOverlayStyle.dark;
    final leading = this.leading;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: overlay,
      child: Semantics(
        container: true,
        child: SafeArea(
          bottom: false,
          child: SizedBox(
            height: toolbarHeight,
            child: NavigationToolbar(
              leading: leading == null
                  ? null
                  : ConstrainedBox(
                      constraints: BoxConstraints.tightFor(width: leadingWidth),
                      child: Center(child: leading),
                    ),
              middle: DefaultTextStyle(
                style:
                    titleTextStyle ??
                    LauncherTextStyle.headline
                        .of(context)
                        .copyWith(color: theme.colorScheme.onSurface),
                softWrap: false,
                overflow: TextOverflow.ellipsis,
                child: title,
              ),
              trailing: actions.isEmpty
                  ? null
                  : Row(mainAxisSize: MainAxisSize.min, children: actions),
              middleSpacing: titleSpacing,
            ),
          ),
        ),
      ),
    );
  }
}
