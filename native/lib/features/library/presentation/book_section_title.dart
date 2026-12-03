import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/app/launcher_navigation.dart';

class BookSectionTitle extends StatelessWidget {
  const BookSectionTitle(this.label, {super.key});
  final String label;

  static TextStyle styleOf(BuildContext context) =>
      (Theme.of(context).textTheme.titleMedium ?? const TextStyle()).copyWith(
        fontSize: MediaQuery.sizeOf(context).width <= launcherCompactWidth
            ? 17
            : 20,
        fontWeight: FontWeight.w600,
        letterSpacing: 0,
        height: 1.3,
      );

  @override
  Widget build(BuildContext context) => Text(label, style: styleOf(context));
}
