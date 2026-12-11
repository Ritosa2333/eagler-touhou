import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';

final _utilityStyle = IconButton.styleFrom(
  fixedSize: const Size(44, 44),
  minimumSize: const Size(44, 44),
  maximumSize: const Size(44, 44),
  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
  padding: EdgeInsets.zero,
  backgroundColor: const Color(0xd118181b),
  foregroundColor: const Color(0xffe8e6e8),
  side: const BorderSide(color: Color(0x12ffffff)),
  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
);

class TouchUtilityPreview extends StatelessWidget {
  const TouchUtilityPreview({
    super.key,
    required this.magnifier,
    required this.showSettings,
  });
  final bool magnifier;
  final bool showSettings;
  @override
  Widget build(BuildContext context) => Flex(
    direction: MediaQuery.orientationOf(context) == Orientation.portrait
        ? Axis.horizontal
        : Axis.vertical,
    textDirection: TextDirection.rtl,
    mainAxisSize: MainAxisSize.min,
    spacing: 8,
    children: [
      for (final child in [
        const Icon(Icons.screen_rotation_outlined, size: 24),
        if (magnifier)
          Text(
            context.strings.touchEditorReset,
            maxLines: 1,
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
          ),
        if (showSettings) const Icon(Icons.settings_outlined, size: 24),
      ])
        IgnorePointer(
          child: IconButton.outlined(
            style: _utilityStyle,
            onPressed: () {},
            icon: child,
          ),
        ),
    ],
  );
}
