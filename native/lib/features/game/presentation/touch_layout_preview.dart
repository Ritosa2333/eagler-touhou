import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/presentation/touch_control_face.dart';
import 'package:touhouonline/features/game/presentation/dashed_outline.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_geometry.dart';

extension TouchControlLabels on TouchControl {
  String labelFor(String gameId, LauncherStrings strings) {
    if (gameId == 'th075') {
      switch (this) {
        case TouchControl.fire:
          return 'A ${strings.touchEditorLight}';
        case TouchControl.focus:
          return 'B ${strings.touchEditorHeavy}';
        case TouchControl.bomb:
          return 'C ${strings.touchEditorProjectile}';
        case TouchControl.function:
          return 'D ${strings.touchEditorDash}';
        default:
          break;
      }
    }
    return switch (this) {
      TouchControl.focus =>
        gameId == 'th01' ? strings.touchEditorSlide : strings.touchEditorFocus,
      TouchControl.fire => strings.touchEditorFire,
      TouchControl.bomb => 'BOMB',
      TouchControl.joystick => strings.touchEditorStick,
      TouchControl.escape => 'ESC',
      TouchControl.restart => 'R',
      TouchControl.function =>
        const {'th03', 'th19'}.contains(gameId)
            ? strings.touchEditorCharge
            : strings.touchEditorSpecial,
      TouchControl.thpracTab => 'Tab',
      TouchControl.thpracMenu => strings.touchEditorCheatMenu,
    };
  }
}

class TouchLayoutPreview extends StatelessWidget {
  const TouchLayoutPreview({
    super.key,
    required this.game,
    required this.options,
    required this.template,
    required this.profile,
    required this.safeArea,
    required this.controls,
    required this.selected,
    required this.opacity,
    required this.adjustingViewport,
    required this.sensitivity,
    required this.onSelect,
    required this.onMove,
    required this.onResize,
    required this.onViewport,
    required this.utilities,
    this.reserved,
  });

  final Game game;
  final TouchOptions options;
  final TouchTemplate template;
  final TouchProfile profile;
  final Rect safeArea;
  final List<TouchControl> controls;
  final TouchControl selected;
  final double opacity;
  final bool adjustingViewport;
  final double? sensitivity;
  final ValueChanged<TouchControl> onSelect;
  final void Function(TouchControl, Offset) onMove;
  final void Function(TouchControl, double) onResize;
  final ValueChanged<double> onViewport;
  final Rect? reserved;
  final Widget utilities;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      final size = Size(constraints.maxWidth, constraints.maxHeight);
      if (size.width < 32 || size.height < 28) return const SizedBox.shrink();
      final strings = context.strings;
      final rects = <TouchControl, Rect>{
        for (final control in controls)
          control: touchControlRect(control, size, safeArea, template, profile),
      };
      final sorted = [...controls]
        ..sort(
          (a, b) => profile.controls[a]!.priority.compareTo(
            profile.controls[b]!.priority,
          ),
        );
      return ColoredBox(
        color: Color(adjustingViewport ? 0xff080808 : 0xff060606),
        child: Stack(
          fit: StackFit.expand,
          children: [
            Positioned(
              left: profile.viewportX * size.width,
              top: 0,
              width: size.width,
              height: size.height,
              child: game.artwork == null
                  ? const SizedBox.shrink()
                  : Image.asset(
                      'assets/book-covers/${game.artwork}',
                      fit: BoxFit.contain,
                      color: adjustingViewport
                          ? null
                          : Colors.black.withValues(alpha: .28),
                      colorBlendMode: BlendMode.srcATop,
                      excludeFromSemantics: true,
                    ),
            ),
            Positioned.fill(
              left: safeArea.left,
              top: safeArea.top,
              right: size.width - safeArea.right,
              bottom: size.height - safeArea.bottom,
              child: IgnorePointer(
                child: CustomPaint(
                  painter: const DashedOutline(Color(0x2effffff), 12),
                ),
              ),
            ),
            if (sensitivity case final gain? when !adjustingViewport)
              _SensitivityPreview(
                key: ObjectKey(template),
                size: size,
                gain: gain,
              ),
            Positioned(
              right: size.width - safeArea.right + 4,
              top: safeArea.top + 4,
              child: utilities,
            ),
            if (adjustingViewport)
              GestureDetector(
                key: const ValueKey('touch-viewport-gesture'),
                behavior: HitTestBehavior.opaque,
                dragStartBehavior: DragStartBehavior.down,
                onHorizontalDragUpdate: (event) =>
                    onViewport(event.delta.dx / size.width),
                child: Align(
                  alignment: Alignment.bottomCenter,
                  child: Padding(
                    padding: const EdgeInsets.all(8),
                    child: Text(
                      strings.touchEditorDragViewport,
                      textAlign: TextAlign.center,
                    ),
                  ),
                ),
              )
            else
              for (final control in sorted)
                Positioned(
                  key: ValueKey(control),
                  left: rects[control]!.left,
                  top: rects[control]!.top,
                  width:
                      rects[control]!.width +
                      11 *
                          rects[control]!.width /
                          touchControlSize(template, control, size).width,
                  height:
                      rects[control]!.height +
                      11 *
                          rects[control]!.height /
                          touchControlSize(template, control, size).height,
                  child: _button(context, control, rects, size),
                ),
          ],
        ),
      );
    },
  );

  Widget _button(
    BuildContext context,
    TouchControl control,
    Map<TouchControl, Rect> rects,
    Size size,
  ) {
    final selected = this.selected == control;
    final rect = rects[control]!;
    final scale = rect.width / touchControlSize(template, control, size).width;
    final strings = context.strings;
    final label = control.labelFor(game.id, strings);
    final collision =
        (reserved?.overlaps(rect) ?? false) ||
        rects.entries.any((entry) {
          if (entry.key == control || !rect.overlaps(entry.value)) return false;
          final overlap = rect.intersect(entry.value);
          return overlap.width * overlap.height >=
              .28 *
                  math.min(
                    rect.width * rect.height,
                    entry.value.width * entry.value.height,
                  );
        });
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      onTap: () => onSelect(control),
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: 0,
            top: 0,
            width: rect.width,
            height: rect.height,
            child: _PreviewDrag(
              key: ValueKey('touch-preview-${control.name}'),
              onTap: () => onSelect(control),
              onStart: (_) {
                onSelect(control);
                return _PreviewPointerDrag(
                  (delta) => onMove(
                    control,
                    Offset(
                      delta.dx / safeArea.width,
                      delta.dy / safeArea.height,
                    ),
                  ),
                );
              },
              child: TouchControlFace(
                gameId: game.id,
                control: control,
                placementScale: scale,
                options: options,
                label: label,
                selected: selected,
                collision: collision,
                opacity: opacity,
              ),
            ),
          ),
          Positioned(
            right: 0,
            bottom: 0,
            width: 26 * scale,
            height: 26 * scale,
            child: Tooltip(
              message: strings.touchEditorResize,
              child: _PreviewDrag(
                key: selected
                    ? const ValueKey('touch-preview-resize')
                    : ValueKey('touch-preview-resize-${control.name}'),
                onStart: (_) {
                  onSelect(control);
                  final initial = profile.controls[control]!;
                  var delta = Offset.zero;
                  var previousScale = initial.scale;
                  return _PreviewPointerDrag((change) {
                    delta += change;
                    final multiplier =
                        ((rect.width + delta.dx) * rect.width +
                            (rect.height + delta.dy) * rect.height) /
                        (rect.width * rect.width + rect.height * rect.height);
                    final next = (initial.scale * multiplier).clamp(.6, 3.0);
                    onResize(control, next - previousScale);
                    previousScale = next;
                  });
                },
                child: DecoratedBox(
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    color: Color(0xffb52e49),
                  ),
                  child: Center(
                    child: Icon(
                      Icons.south_east,
                      size: 18 * scale,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SensitivityPreview extends StatefulWidget {
  const _SensitivityPreview({
    super.key,
    required this.size,
    required this.gain,
  });

  final Size size;
  final double gain;

  @override
  State<_SensitivityPreview> createState() => _SensitivityPreviewState();
}

class _SensitivityPreviewState extends State<_SensitivityPreview> {
  Offset? _delta;

  Drag? _start(Offset _) {
    if (_delta != null) return null;
    setState(() => _delta = Offset.zero);
    return _PreviewPointerDrag(
      (delta) => setState(() => _delta = _delta! + delta),
      onEnd: () => setState(() => _delta = null),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final center = widget.size.center(Offset.zero);
    final target = center + (_delta ?? Offset.zero) * widget.gain;
    final position = Offset(
      target.dx.clamp(0.0, widget.size.width),
      target.dy.clamp(0.0, widget.size.height),
    );
    return _PreviewDrag(
      key: const ValueKey('touch-sensitivity-background'),
      onStart: _start,
      child: Stack(
        children: [
          Positioned(
            left: position.dx - 14,
            top: position.dy - 14,
            child: Container(
              key: const ValueKey('touch-sensitivity-target'),
              width: 28,
              height: 28,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: _delta == null
                    ? colors.surfaceContainerHigh
                    : colors.primaryContainer,
                border: Border.all(
                  width: 2,
                  color: _delta == null ? colors.onSurface : colors.primary,
                ),
              ),
              alignment: Alignment.center,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: colors.onSurface,
                ),
                child: const SizedBox.square(dimension: 5),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PreviewDrag extends StatelessWidget {
  const _PreviewDrag({
    super.key,
    this.onTap,
    required this.onStart,
    required this.child,
  });

  final VoidCallback? onTap;
  final GestureMultiDragStartCallback onStart;
  final Widget child;

  @override
  Widget build(BuildContext context) => RawGestureDetector(
    behavior: HitTestBehavior.opaque,
    excludeFromSemantics: true,
    gestures: {
      if (onTap != null)
        TapGestureRecognizer:
            GestureRecognizerFactoryWithHandlers<TapGestureRecognizer>(
              TapGestureRecognizer.new,
              (recognizer) => recognizer.onTap = onTap,
            ),
      // Preview gestures can claim either axis before the outer view scrolls.
      ImmediateMultiDragGestureRecognizer:
          GestureRecognizerFactoryWithHandlers<
            ImmediateMultiDragGestureRecognizer
          >(
            ImmediateMultiDragGestureRecognizer.new,
            (recognizer) => recognizer.onStart = onStart,
          ),
    },
    child: child,
  );
}

class _PreviewPointerDrag extends Drag {
  _PreviewPointerDrag(this.onUpdate, {this.onEnd});

  final ValueChanged<Offset> onUpdate;
  final VoidCallback? onEnd;

  @override
  void update(DragUpdateDetails details) => onUpdate(details.delta);

  @override
  void end(DragEndDetails details) => onEnd?.call();

  @override
  void cancel() => onEnd?.call();
}
