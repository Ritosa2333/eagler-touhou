import 'package:material_ui/material_ui.dart';

bool messagesVisible(BuildContext context) {
  // Announcements are the first tab. Fullscreen conversations have no tabs.
  final tabs = DefaultTabController.maybeOf(context);
  return (ModalRoute.of(context)?.isCurrent ?? true) &&
      (tabs == null || tabs.index == 1);
}
