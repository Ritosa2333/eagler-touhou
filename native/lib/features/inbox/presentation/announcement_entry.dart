import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';
import 'package:touhouonline/features/account/presentation/account_avatar.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';

class AnnouncementEntry extends StatefulWidget {
  const AnnouncementEntry({
    super.key,
    required this.api,
    required this.entry,
    this.preview = false,
    this.connectAbove = false,
    this.connectBelow = false,
  });

  final AccountApi api;
  final PublicAnnouncement entry;
  final bool preview;
  final bool connectAbove;
  final bool connectBelow;

  @override
  State<AnnouncementEntry> createState() => _AnnouncementEntryState();
}

class _AnnouncementEntryState extends State<AnnouncementEntry> {
  bool expanded = false;

  @override
  Widget build(BuildContext context) {
    final entry = widget.entry;
    final username = entry.authorUsername;
    final theme = Theme.of(context);
    final strings = context.strings;
    final age = DateTime.now().difference(entry.publishedAt);
    final relativeTime = switch (age) {
      Duration(inDays: final days) when days > 0 => strings.announcementDaysAgo(
        days,
      ),
      Duration(inHours: final hours) when hours > 0 =>
        strings.announcementHoursAgo(hours),
      Duration(inMinutes: final minutes) when minutes > 0 =>
        strings.announcementMinutesAgo(minutes),
      _ => strings.announcementJustNow,
    };
    final timestamp = DateFormat('yyyy.MM.dd HH:mm:ss')
        .format(entry.publishedAt.toUtc().add(const Duration(hours: 8)));
    final byline = strings.announcementByline(
      entry.author,
      '$timestamp (UTC+8)',
    );
    final metadataStyle = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    final preview = widget.preview;
    final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
    final avatarSize = preview ? 32.0 : 35.0;
    final limit = preview ? 6 : 10;
    final row = Padding(
      padding: EdgeInsets.only(bottom: widget.connectBelow ? 27 : 0),
      child: Row(
        spacing: preview ? 10 : (compact ? 8 : 16),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          AccountAvatar(api: widget.api, username: username, size: avatarSize),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Text(relativeTime, style: metadataStyle),
                LayoutBuilder(
                  builder: (context, constraints) {
                    final style = switch ((preview, compact)) {
                      (true, _) => theme.textTheme.bodyMedium!.copyWith(
                        height: 22 / 14,
                      ),
                      (false, true) => theme.textTheme.bodyLarge!.copyWith(
                        fontSize: 15,
                        height: 22 / 15,
                      ),
                      _ => theme.textTheme.bodyLarge!.copyWith(height: 23 / 16),
                    };
                    final painter = TextPainter(
                      text: TextSpan(text: entry.body, style: style),
                      textDirection: Directionality.of(context),
                      textScaler: MediaQuery.textScalerOf(context),
                      maxLines: limit,
                    )..layout(maxWidth: constraints.maxWidth);
                    final overflow = painter.didExceedMaxLines;
                    painter.dispose();
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          entry.body,
                          style: style,
                          maxLines: expanded ? null : limit,
                          overflow: expanded ? null : TextOverflow.ellipsis,
                        ),
                        if (overflow)
                          TextButton(
                            onPressed: () =>
                                setState(() => expanded = !expanded),
                            child: Text(
                              expanded
                                  ? context.strings.announcementLess
                                  : context.strings.announcementMore,
                            ),
                          ),
                      ],
                    );
                  },
                ),
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    byline,
                    style: metadataStyle?.copyWith(fontSize: 11),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
    if (!widget.connectAbove && !widget.connectBelow) return row;
    final colors = theme.colorScheme;
    return Stack(
      children: [
        PositionedDirectional(
          start: (avatarSize - 1) / 2,
          width: 1,
          top: widget.connectAbove ? 0 : avatarSize / 2,
          bottom: widget.connectBelow ? 0 : null,
          height: widget.connectBelow ? null : avatarSize / 2,
          child: ColoredBox(
            key: const ValueKey('announcement timeline divider'),
            color: Color.alphaBlend(
              colors.primary.withValues(alpha: .42),
              colors.outlineVariant,
            ),
          ),
        ),
        row,
      ],
    );
  }
}
