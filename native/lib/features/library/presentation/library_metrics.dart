import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

double bookCardCaptionHeight(BuildContext context) {
  final scaler = MediaQuery.textScalerOf(context);
  return (scaler.scale(14) * 1.4).ceilToDouble() +
      (scaler.scale(11) * 1.45).ceilToDouble() +
      29;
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

double mobileBookCaptionHeight(BuildContext context, List<Game> games) {
  final codeStyle = Theme.of(context).textTheme.labelSmall
      ?.copyWith(letterSpacing: 0);
  return games.fold(44.0, (height, game) {
    // The number may wrap below the single-line title at narrow widths.
    final required =
        _bookTextHeight(
          context,
          TextSpan(text: game.title, style: LauncherControl.label(context)),
        ) +
        _bookTextHeight(
          context,
          TextSpan(text: game.displayCode, style: codeStyle),
        ) +
        8;
    return required > height ? required : height;
  });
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
