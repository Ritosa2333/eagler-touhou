import 'package:material_ui/material_ui.dart';
import 'package:flutter/gestures.dart';
import 'package:touhouonline/l10n/strings.dart';

/// The movable Web-style workbench frame. Editing and persistence stay with
/// TouchLayoutEditor; the frame owns no game state.
class TouchLayoutWorkbench extends StatelessWidget {
  const TouchLayoutWorkbench({
    super.key,
    required this.panelPosition,
    required this.panelWidth,
    required this.maximumHeight,
    required this.orientation,
    required this.collapsed,
    required this.busy,
    required this.feedback,
    required this.onMoveDelta,
    required this.onMoveEnd,
    required this.onToggle,
    required this.onSave,
    required this.onExit,
    required this.body,
  });
  final Offset panelPosition;
  final double panelWidth, maximumHeight;
  final Orientation orientation;
  final bool collapsed, busy;
  final String? feedback;
  final ValueChanged<Offset> onMoveDelta;
  final VoidCallback onToggle, onSave, onExit, onMoveEnd;
  final Widget body;
  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final showHint =
        MediaQuery.sizeOf(context).height > 500 || feedback != null;
    return Positioned(
      left: panelPosition.dx,
      top: panelPosition.dy,
      width: panelWidth,
      child: Container(
        constraints: BoxConstraints(maxHeight: maximumHeight),
        decoration: BoxDecoration(
          color: const Color(0xff1f2024),
          border: Border.all(color: const Color(0xff37383f)),
          borderRadius: BorderRadius.circular(10),
          boxShadow: const [
            BoxShadow(
              color: Color(0x44000000),
              blurRadius: 36,
              offset: Offset(0, 10),
            ),
          ],
        ),
        child: Material(
          type: MaterialType.transparency,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: 48,
                child: Row(
                  children: [
                    Expanded(
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        dragStartBehavior: DragStartBehavior.down,
                        onPanEnd: (_) => onMoveEnd(),
                        onPanUpdate: (event) => onMoveDelta(event.delta),
                        child: Padding(
                          padding: const EdgeInsets.only(left: 12),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.drag_indicator,
                                size: 18,
                                color: Color(0xff777980),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  strings.touchEditorTitle,
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  color: const Color(0xff292a2f),
                                  borderRadius: BorderRadius.circular(3),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 3,
                                  ),
                                  child: Text(
                                    orientation == Orientation.landscape
                                        ? strings.touchEditorLandscape
                                        : strings.touchEditorPortrait,
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: Color(0xffb0b0b9),
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: collapsed
                          ? strings.touchEditorExpand
                          : strings.touchEditorCollapse,
                      onPressed: onToggle,
                      icon: Icon(
                        collapsed
                            ? Icons.keyboard_arrow_down
                            : Icons.keyboard_arrow_up,
                        size: 18,
                      ),
                    ),
                  ],
                ),
              ),
              if (!collapsed) ...[
                Flexible(
                  child: SingleChildScrollView(
                    key: const PageStorageKey('touch-editor-fields'),
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                    child: body,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (showHint)
                        Text(
                          feedback ?? strings.touchSettingsAutoSave,
                          style: const TextStyle(
                            fontSize: 11,
                            height: 1.5,
                            color: Color(0xffb0b0b9),
                          ),
                          semanticsLabel: feedback,
                        ),
                      if (showHint) const SizedBox(height: 6),
                      Row(
                        spacing: 8,
                        children: [
                          Expanded(
                            child: OutlinedButton(
                              onPressed: busy ? null : onExit,
                              child: Text(strings.touchEditorExit),
                            ),
                          ),
                          Expanded(
                            child: FilledButton(
                              onPressed: busy ? null : onSave,
                              child: Text(strings.touchEditorSave),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
