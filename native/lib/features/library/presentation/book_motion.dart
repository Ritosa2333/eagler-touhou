import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

const bookMotionDuration = Duration(milliseconds: 180);

class BookOrderMotion extends StatefulWidget {
  const BookOrderMotion({
    super.key,
    required this.layout,
    required this.slots,
    required this.builder,
  });

  final Object layout;
  final Map<Object, Offset> slots;
  final Widget Function(
    BuildContext context,
    Animation<Offset> Function(Object) movement,
  )
  builder;

  @override
  State<BookOrderMotion> createState() => _BookOrderMotionState();
}

class _BookOrderMotionState extends State<BookOrderMotion>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: bookMotionDuration,
    value: 1,
  );
  final _deltas = <Object, Offset>{};
  bool _reduced = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduced = MediaQuery.disableAnimationsOf(context);
    if (_reduced) _snap();
  }

  void _snap() {
    _deltas.clear();
    if (_controller.value != 1) _controller.value = 1;
  }

  @override
  void didUpdateWidget(BookOrderMotion oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_reduced || oldWidget.layout != widget.layout) {
      _snap();
      return;
    }
    if (mapEquals(oldWidget.slots, widget.slots)) return;

    final remaining = 1 - Curves.easeOutCubic.transform(_controller.value);
    final deltas = <Object, Offset>{};
    for (final MapEntry(key: key, value: target) in widget.slots.entries) {
      final previous = oldWidget.slots[key];
      if (previous == null) continue;
      final delta =
          previous - target + (_deltas[key] ?? Offset.zero) * remaining;
      if (delta.distance < .001) continue;
      // Keep items arriving from well outside the viewport near their new slot.
      deltas[key] = delta.distance > 4 ? delta / delta.distance * 4 : delta;
    }
    _deltas
      ..clear()
      ..addAll(deltas);
    if (_deltas.isEmpty) {
      _snap();
    } else {
      _controller.forward(from: 0);
    }
  }

  Animation<Offset> _movement(Object key) {
    final delta = _deltas[key];
    if (delta == null) return const AlwaysStoppedAnimation(Offset.zero);
    return _controller
        .drive(CurveTween(curve: Curves.easeOutCubic))
        .drive(Tween(begin: delta, end: Offset.zero));
  }

  @override
  Widget build(BuildContext context) => widget.builder(context, _movement);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }
}

class BookTileHover extends StatefulWidget {
  const BookTileHover({super.key, required this.builder});

  final Widget Function(BuildContext, bool) builder;

  @override
  State<BookTileHover> createState() => _BookTileHoverState();
}

class _BookTileHoverState extends State<BookTileHover> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) => MouseRegion(
    onEnter: (_) => setState(() => _hovered = true),
    onExit: (_) => setState(() => _hovered = false),
    child: widget.builder(context, _hovered),
  );
}
