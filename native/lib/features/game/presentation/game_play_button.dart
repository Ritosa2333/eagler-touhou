import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

class GamePlayButton extends StatelessWidget {
  const GamePlayButton({
    super.key,
    required this.onPressed,
    required this.presented,
  });

  final VoidCallback? onPressed;
  final bool presented;

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final label = onPressed != null
        ? strings.startGame
        : presented
        ? strings.roomPlaying
        : strings.openingGame;
    return FilledButton.icon(
      style: FilledButton.styleFrom(
        backgroundColor: const Color(0xFF95C796),
        foregroundColor: const Color(0xFF132C1C),
        textStyle: LauncherControl.label(context)
            .copyWith(fontWeight: FontWeight.w700),
        minimumSize: const Size(48, LauncherControl.height),
        shape: LauncherControl.shape,
        iconSize: LauncherControl.iconSize,
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        padding: const EdgeInsets.symmetric(horizontal: 10),
      ),
      onPressed: onPressed,
      icon: const Icon(Icons.play_arrow),
      label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
    );
  }
}
