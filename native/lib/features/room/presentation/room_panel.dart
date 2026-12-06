import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/appearance/presentation/launcher_background.dart';
import 'package:touhouonline/shared/ui/launcher_typography.dart';

Color roomPanelFill(BuildContext context) {
  final colors = Theme.of(context).colorScheme;
  return colors.brightness == Brightness.dark
      ? LauncherBackdrop.tint(
          context,
          BackgroundLayer.panel,
          colors.surfaceContainer,
        )
      : colors.surfaceBright;
}

double roomButtonWidth(BuildContext context, String label, double insets) {
  final painter = TextPainter(
    text: TextSpan(
      text: label,
      style: LauncherTextStyle.subheadline.of(context, emphasized: true),
    ),
    textDirection: Directionality.of(context),
    textScaler: MediaQuery.textScalerOf(context),
    maxLines: 1,
  )..layout();
  final width = math.max(64.0, painter.width.ceilToDouble() + insets);
  painter.dispose();
  return width;
}
