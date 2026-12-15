import 'dart:math' as math;

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';

class GamePlayMetrics extends StatelessWidget {
  const GamePlayMetrics({
    super.key,
    required this.playedAt,
    required this.duration,
    required this.hasSave,
    required this.compact,
  });

  final DateTime? playedAt;
  final num? duration;
  final bool hasSave;
  final bool compact;

  double get _iconSize => compact ? 18 : 21;
  double get _iconGap => compact ? 8 : 12;
  double get _columnGap => compact ? 10 : 14;

  TextStyle? _style(BuildContext context) =>
      Theme.of(context).textTheme.bodySmall?.copyWith(fontSize: 12);

  List<(String, String)> _entries(BuildContext context) {
    final strings = context.strings;
    final date = playedAt == null
        ? '—'
        : MaterialLocalizations.of(context)
              .formatShortMonthDay(playedAt!.toLocal());
    final time = duration == null ? '—' : strings.formatPlaytime(duration!);
    return [(strings.lastPlayed, date), (strings.playTime, time)];
  }

  double inlineWidth(BuildContext context) {
    final style = _style(context);
    final direction = Directionality.of(context);
    final scaler = MediaQuery.textScalerOf(context);
    double width(String text) => TextPainter.computeWidth(
      text: TextSpan(text: text, style: style),
      textDirection: direction,
      textScaler: scaler,
      maxLines: 1,
    ).ceilToDouble();
    var total = _columnGap + (hasSave ? _iconSize + _iconGap : 0);
    for (final (label, value) in _entries(context)) {
      total += math.max(width(label), width(value));
    }
    return total;
  }

  @override
  Widget build(BuildContext context) {
    final values = Wrap(
      spacing: _columnGap,
      runSpacing: 5,
      children: [
        for (final (label, value) in _entries(context))
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: _style(context)),
              Text(value, style: _style(context)),
            ],
          ),
      ],
    );
    return Row(
      mainAxisSize: MainAxisSize.min,
      spacing: _iconGap,
      children: [
        if (hasSave)
          Tooltip(
            message: context.strings.cloudSaves,
            child: Icon(LucideIcons.cloudCheck, size: _iconSize),
          ),
        Flexible(child: values),
      ],
    );
  }
}
