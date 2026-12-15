import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/domain/game.dart';

abstract final class BookCardMetrics {
  static const titleSize = 14.0;
  static const titleHeight = 1.4;
  static const subtitleSize = 11.0;
  static const subtitleHeight = 1.45;
  static const gap = 5.0;
  static const inset = 12.0;
}

double bookCardCaptionHeight(BuildContext context) {
  final scaler = MediaQuery.textScalerOf(context);
  return (scaler.scale(BookCardMetrics.titleSize) * BookCardMetrics.titleHeight)
          .ceilToDouble() +
      (scaler.scale(BookCardMetrics.subtitleSize) *
              BookCardMetrics.subtitleHeight)
          .ceilToDouble() +
      // The CJK title and Latin game code share a baseline. Their
      // fractional ascents and descents can straddle one more pixel.
      (scaler.scale(BookCardMetrics.titleSize) > BookCardMetrics.titleSize
          ? 1
          : 0) +
      BookCardMetrics.gap +
      BookCardMetrics.inset * 2;
}

double _bookTextHeight(BuildContext context, InlineSpan content) {
  final painter = TextPainter(
    text: TextSpan(
      style: DefaultTextStyle.of(context).style,
      children: [content],
    ),
    textDirection: Directionality.of(context),
    textScaler: MediaQuery.textScalerOf(context),
    maxLines: 1,
  )..layout();
  final height = painter.height.ceilToDouble();
  painter.dispose();
  return height;
}

double recentBookHeight(BuildContext context, List<Game> games) {
  final theme = Theme.of(context);
  return games.fold(68.0, (height, game) {
    final title = _bookTextHeight(
      context,
      TextSpan(
        text: game.title,
        style: const TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          height: 1.25,
        ),
        children: [
          TextSpan(
            text: game.displayCode,
            style: theme.textTheme.labelSmall?.copyWith(
              fontSize: 11,
              fontWeight: FontWeight.w400,
              letterSpacing: 0,
            ),
          ),
        ],
      ),
    );
    final subtitle = _bookTextHeight(
      context,
      TextSpan(
        text: game.subtitle,
        style: theme.textTheme.bodySmall?.copyWith(fontSize: 11, height: 1.45),
      ),
    );
    final required = title + subtitle + 12;
    return required > height ? required : height;
  });
}
