import 'package:material_ui/material_ui.dart';

class DashedOutline extends CustomPainter {
  const DashedOutline(this.color, this.radius);
  final Color color;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.shortestSide <= 1) return;
    final edge = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(.5),
          Radius.circular(radius),
        ),
      );
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke;
    for (final segment in edge.computeMetrics()) {
      for (var start = 0.0; start < segment.length; start += 4) {
        canvas.drawPath(segment.extractPath(start, start + 2.2), paint);
      }
    }
  }

  @override
  bool shouldRepaint(DashedOutline oldDelegate) =>
      color != oldDelegate.color || radius != oldDelegate.radius;
}
