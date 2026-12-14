import 'package:flutter/gestures.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/library/presentation/book_motion.dart';
import 'package:touhouonline/features/library/presentation/game_row.dart';
import 'package:touhouonline/shared/ui/launcher_palette.dart';

void main() {
  testWidgets('row hover fades the highlight without darkening first', (
    tester,
  ) async {
    for (final brightness in Brightness.values) {
      final scheme = launcherColorScheme(brightness);
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(colorScheme: scheme, useMaterial3: true),
          home: Scaffold(
            body: Align(
              alignment: Alignment.topLeft,
              child: BookTileHover(
                builder: (context, hovered) => BookRowSurface(
                  selected: false,
                  hovered: hovered,
                  onPressed: () {},
                  child: const SizedBox(width: 240, height: 44),
                ),
              ),
            ),
          ),
        ),
      );

      final gesture = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await gesture.addPointer(location: Offset.zero);
      await tester.pump();
      await gesture.moveTo(tester.getCenter(find.byType(BookRowSurface)));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      final color = _rowFill(tester);
      final highlight = scheme.surfaceContainerHigh;
      final sidebar = scheme.surfaceContainerLow;
      expect(color.r, closeTo(highlight.r, 0.001), reason: '$brightness red');
      expect(color.g, closeTo(highlight.g, 0.001), reason: '$brightness green');
      expect(color.b, closeTo(highlight.b, 0.001), reason: '$brightness blue');
      expect(
        color.a,
        inExclusiveRange(0.05, 0.95),
        reason: '$brightness alpha',
      );

      final painted = color.r * color.a + sidebar.r * (1 - color.a);
      final low = sidebar.r < highlight.r ? sidebar.r : highlight.r;
      final high = sidebar.r < highlight.r ? highlight.r : sidebar.r;
      expect(
        painted,
        inInclusiveRange(low - 0.004, high + 0.004),
        reason: '$brightness stays between the sidebar and the highlight',
      );

      await gesture.removePointer();
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    }
  });
}

Color _rowFill(WidgetTester tester) {
  final colors = tester
      .widgetList<Container>(find.byType(Container))
      .map((widget) => widget.decoration)
      .whereType<ShapeDecoration>()
      .map((decoration) => decoration.color)
      .whereType<Color>();
  return colors.single;
}
