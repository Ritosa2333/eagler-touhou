import 'package:material_ui/material_ui.dart';

/// An anchored, persistent explanation. MenuAnchor owns outside dismissal,
/// keyboard closing and positioning, as it does for launcher selects.
class LauncherFieldHelp extends StatelessWidget {
  const LauncherFieldHelp({
    super.key,
    required this.label,
    required this.message,
  });
  final String label, message;
  @override
  Widget build(BuildContext context) => MenuAnchor(
    consumeOutsideTap: true,
    menuChildren: [
      ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: (MediaQuery.sizeOf(context).width - 24).clamp(1.0, 320.0),
        ),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Text(
            message,
            style: Theme.of(context).textTheme.bodySmall
                ?.copyWith(fontSize: 13, height: 1.5),
          ),
        ),
      ),
    ],
    builder: (context, controller, child) => IconButton(
      tooltip: label,
      style: IconButton.styleFrom(
        minimumSize: const Size.square(32),
        maximumSize: const Size.square(32),
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      ),
      icon: const Icon(Icons.help_outline, size: 16),
      onPressed: () =>
          controller.isOpen ? controller.close() : controller.open(),
    ),
  );
}
