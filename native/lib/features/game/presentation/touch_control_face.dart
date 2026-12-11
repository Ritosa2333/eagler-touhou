import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

/// Visual face used by the editor. Contact ownership belongs to the preview.
class TouchControlFace extends StatelessWidget {
  const TouchControlFace({
    super.key,
    required this.gameId,
    required this.control,
    required this.placementScale,
    required this.options,
    required this.label,
    required this.selected,
    required this.collision,
    required this.opacity,
  });
  final String gameId, label;
  final TouchControl control;
  final double placementScale, opacity;
  final TouchOptions options;
  final bool selected, collision;
  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final scale = placementScale;
    final circle =
        control == TouchControl.bomb ||
        control == TouchControl.joystick ||
        control == TouchControl.function;
    final heldFire = gameId == 'th09';
    final on = gameId != 'th075' && !heldFire && control == TouchControl.fire;
    final foreground = on ? const Color(0xff32243d) : const Color(0xffe8e6e8);
    final background = control == TouchControl.joystick
        ? const Color(0xb32a2232)
        : on
        ? const Color(0xffe7d6ef)
        : const Color(0xd118181b);
    TextStyle type(double size, [FontWeight weight = FontWeight.w600]) =>
        TextStyle(
          fontSize: size * scale,
          fontWeight: weight,
          color: foreground,
          height: 1.15,
          letterSpacing: 0,
        );
    final Widget content = gameId == 'th075' && control != TouchControl.joystick
        ? Text(label, maxLines: 1, softWrap: false, style: type(13))
        : switch (control) {
            TouchControl.bomb => Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text('B', style: type(24, FontWeight.w700)),
                SizedBox(height: 5 * scale),
                Text(
                  'BOMB',
                  style: type(8).copyWith(letterSpacing: .96 * scale),
                ),
              ],
            ),
            TouchControl.fire => Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(label, style: type(17)),
                SizedBox(height: 5 * scale),
                Text(
                  heldFire
                      ? strings.touchActionHold
                      : strings.touchActionToggle,
                  style: type(10, FontWeight.w500),
                ),
              ],
            ),
            TouchControl.focus => Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: label, style: type(18)),
                  TextSpan(
                    text: options.focus == 'toggle-button'
                        ? strings.touchActionToggle
                        : strings.touchActionHold,
                    style: type(10, FontWeight.w500),
                  ),
                ],
              ),
            ),
            TouchControl.joystick => Stack(
              fit: StackFit.expand,
              alignment: Alignment.center,
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: background,
                    border: Border.all(color: const Color(0x24dac1e8)),
                  ),
                ),
                FractionallySizedBox(
                  widthFactor: .72,
                  heightFactor: .72,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: const Color(0x33e7d6ef)),
                    ),
                  ),
                ),
                Center(
                  child: Container(
                    width:
                        (MediaQuery.sizeOf(context).width <= 760 ? 44 : 48) *
                        scale,
                    height:
                        (MediaQuery.sizeOf(context).width <= 760 ? 44 : 48) *
                        scale,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: const Color(0xff65516f),
                      border: Border.all(color: const Color(0x17ffffff)),
                    ),
                  ),
                ),
              ],
            ),
            _ => Text(
              label,
              style: type(
                (control == TouchControl.thpracMenu ? 11 : 12) / scale,
              ),
            ),
          };
    return Opacity(
      opacity: opacity,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: control == TouchControl.joystick
              ? Colors.transparent
              : background,
          borderRadius: BorderRadius.circular(
            control == TouchControl.joystick
                ? 0
                : circle
                ? 999
                : 12 * scale,
          ),
          border: Border.all(
            color: control == TouchControl.joystick && !selected
                ? Colors.transparent
                : collision
                ? const Color(0xffffd889)
                : selected
                ? const Color(0xffececef)
                : control == TouchControl.joystick
                ? const Color(0x24dac1e8)
                : const Color(0x12ffffff),
            width: selected ? 2 : 1,
            strokeAlign: selected ? 4 : BorderSide.strokeAlignInside,
          ),
          boxShadow: collision
              ? const [BoxShadow(color: Color(0x4dffcf66), spreadRadius: 5)]
              : selected
              ? const [BoxShadow(color: Color(0x6bd94d55), spreadRadius: 5)]
              : null,
        ),
        child: Center(
          child: ExcludeSemantics(
            child: control == TouchControl.joystick
                ? content
                : FittedBox(fit: BoxFit.scaleDown, child: content),
          ),
        ),
      ),
    );
  }
}
