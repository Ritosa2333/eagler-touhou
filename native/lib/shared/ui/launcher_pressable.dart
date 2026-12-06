import 'package:material_ui/material_ui.dart';

/// A pressable, focusable surface with the launcher's hover, press, and focus
/// ring. It owns the states the call sites used to get from Prism's
/// `PressSurface`, without the ink-sparkle shader.
class LauncherPressable extends StatefulWidget {
  const LauncherPressable({
    super.key,
    required this.fill,
    required this.shape,
    required this.child,
    this.onPressed,
    this.selected = false,
    this.showsHover = true,
  });

  final Color fill;
  final OutlinedBorder shape;
  final Widget child;
  final VoidCallback? onPressed;
  final bool selected;
  final bool showsHover;

  @override
  State<LauncherPressable> createState() => _LauncherPressableState();
}

class _LauncherPressableState extends State<LauncherPressable> {
  static const _fade = Duration(milliseconds: 200);
  static const _hoverAlpha = 0.04;
  static const _pressAlpha = 0.10;

  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  bool get _enabled => widget.onPressed != null;

  void _activate() => widget.onPressed?.call();

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final overlay = colors.onSurface;
    var fill = widget.fill;
    if (_enabled && widget.showsHover && _hovered) {
      fill = Color.alphaBlend(overlay.withValues(alpha: _hoverAlpha), fill);
    }
    if (_enabled && _pressed) {
      fill = Color.alphaBlend(overlay.withValues(alpha: _pressAlpha), fill);
    }
    final side = _focused
        ? BorderSide(
            color: colors.primary,
            width: 2,
            strokeAlign: BorderSide.strokeAlignInside,
          )
        : widget.shape.side;
    final shape = widget.shape.copyWith(side: side);
    final duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : _fade;
    return Semantics(
      button: true,
      enabled: _enabled,
      selected: widget.selected,
      child: FocusableActionDetector(
        enabled: _enabled,
        onShowHoverHighlight: (value) => setState(() => _hovered = value),
        onShowFocusHighlight: (value) => setState(() => _focused = value),
        actions: {
          ActivateIntent: CallbackAction<ActivateIntent>(
            onInvoke: (_) {
              _activate();
              return null;
            },
          ),
          ButtonActivateIntent: CallbackAction<ButtonActivateIntent>(
            onInvoke: (_) {
              _activate();
              return null;
            },
          ),
        },
        child: MouseRegion(
          cursor: _enabled ? SystemMouseCursors.click : MouseCursor.defer,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: _enabled ? (_) => setState(() => _pressed = true) : null,
            onTapUp: _enabled ? (_) => setState(() => _pressed = false) : null,
            onTapCancel: _enabled
                ? () => setState(() => _pressed = false)
                : null,
            onTap: _enabled ? _activate : null,
            child: AnimatedContainer(
              duration: duration,
              curve: Curves.fastOutSlowIn,
              decoration: ShapeDecoration(color: fill, shape: shape),
              child: widget.child,
            ),
          ),
        ),
      ),
    );
  }
}
