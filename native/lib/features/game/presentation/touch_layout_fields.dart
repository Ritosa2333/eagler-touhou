import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_field_help.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_preview.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_slider.dart';

/// Option edits are persisted by the editor; this form owns only disclosure UI.
class TouchLayoutFields extends StatefulWidget {
  const TouchLayoutFields({
    super.key,
    required this.gameId,
    required this.options,
    required this.profile,
    required this.catalog,
    required this.visible,
    required this.selected,
    required this.saving,
    required this.restrictsMovement,
    required this.onOption,
    required this.onSelect,
    required this.onPlace,
    required this.onSensitivityPreview,
    required this.onOpacityPreview,
  });
  final String gameId;
  final TouchOptions options;
  final TouchProfile profile;
  final TouchCatalog catalog;
  final List<TouchControl> visible;
  final TouchControl selected;
  final bool saving, restrictsMovement;
  final void Function(String, Object) onOption;
  final ValueChanged<TouchControl> onSelect;
  final void Function(TouchControl, {Offset? position, double? scale}) onPlace;
  final ValueChanged<double?> onSensitivityPreview, onOpacityPreview;
  @override
  State<TouchLayoutFields> createState() => _TouchLayoutFieldsState();
}

class _TouchLayoutFieldsState extends State<TouchLayoutFields> {
  bool _customSensitivity = false;
  bool get _fighting => widget.gameId == 'th075';
  @override
  Widget build(BuildContext context) {
    final options = widget.options,
        visible = widget.visible,
        selected = widget.selected;
    final strings = context.strings;
    final placement = widget.profile.controls[selected]!;
    final sensitivity = options.sensitivity;
    final custom =
        _customSensitivity || !const [100, 150, 200].contains(sensitivity);
    final colors = Theme.of(context).colorScheme;
    final joystick = options.joystick;
    return Column(
      spacing: 10,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _selectField(
          context,
          strings.touchEditorMove,
          options.movement,
          {
            if (!_fighting) ...{
              'touch': strings.touchEditorDrag,
              'touch-unlimited': strings.touchEditorUnlimited,
            },
            'joystick': strings.touchEditorJoystick,
            'joystick-free': strings.touchEditorFreeJoystick,
          },
          (value) => widget.onOption('touchMovementMode', value),
          disabled: {if (widget.restrictsMovement) 'touch-unlimited'},
        ),
        if (widget.restrictsMovement && !_fighting)
          Text(
            strings.roomLimitMovement,
            style: Theme.of(context).textTheme.bodySmall
                ?.copyWith(color: colors.onSurfaceVariant),
          ),
        if (!_fighting && widget.gameId != 'th01')
          _selectField(
            context,
            strings.touchEditorFocusMethod,
            options.focus,
            {
              'hold-button': strings.touchEditorFocusHold,
              'toggle-button': strings.touchEditorFocusToggle,
              'two-finger': strings.touchEditorFocusTwo,
            },
            (value) => widget.onOption('touchFocusMode', value),
            disabled: {if (joystick) 'two-finger'},
          ),
        if (!_fighting) ...[
          Row(
            children: [
              Expanded(
                child: Row(
                  children: [
                    Flexible(
                      child: Text(
                        strings.touchEditorSensitivity,
                        style: TextStyle(
                          color: joystick
                              ? colors.onSurfaceVariant
                              : colors.onSurface,
                        ),
                      ),
                    ),
                    LauncherFieldHelp(
                      label:
                          '${strings.help} | ${strings.touchEditorSensitivity}',
                      message: strings.touchEditorSensitivityHint,
                    ),
                  ],
                ),
              ),
              Text('$sensitivity%'),
            ],
          ),
          LauncherSegments<String>(
            height: 40,
            segments: [
              for (final value in ['100', '150', '200', 'custom'])
                ButtonSegment(
                  value: value,
                  label: Text(
                    value == 'custom' ? strings.touchEditorCustom : '$value%',
                  ),
                ),
            ],
            value: custom ? 'custom' : sensitivity.toString(),
            onChanged: joystick || widget.saving
                ? null
                : (value) {
                    setState(() => _customSensitivity = value == 'custom');
                    if (value != 'custom') {
                      widget.onOption('touchSensitivity', int.parse(value));
                    }
                  },
          ),
          if (custom)
            TouchLayoutSlider(
              label: strings.touchEditorCustomSensitivity,
              value: sensitivity.toDouble(),
              min: 100,
              max: 300,
              divisions: 200,
              onPreview: widget.onSensitivityPreview,
              onChanged: joystick || widget.saving
                  ? null
                  : (value) =>
                        widget.onOption('touchSensitivity', value.round()),
            ),
          _toggle(
            strings.touchEditorDoubleBomb,
            options.doubleTapBomb,
            'doubleTapBombEnabled',
            hint: strings.touchEditorDoubleBombHint,
          ),
        ],
        _toggle(
          'R',
          options.restart,
          'restartButtonEnabled',
          hint: strings.touchEditorRestartHint,
        ),
        _toggle(
          strings.touchEditorThprac,
          options.thprac,
          'thpracTouchControlsEnabled',
          hint: strings.touchEditorThpracHint,
        ),
        TouchLayoutSlider(
          label: strings.touchEditorOpacity,
          hint: strings.touchEditorOpacityHint,
          value: options.opacity.toDouble(),
          min: 20,
          max: 100,
          divisions: 16,
          onPreview: widget.onOpacityPreview,
          onChanged: widget.saving
              ? null
              : (value) =>
                    widget.onOption('touchControlOpacity', value.round()),
        ),
        ExpansionTile(
          key: const PageStorageKey('touch-control-options'),
          title: Text(strings.touchControlOptions),
          tilePadding: EdgeInsets.zero,
          children: [
            _selectField(context, strings.touchEditorChoose, selected.name, {
              for (final control in visible)
                control.name: control.labelFor(widget.gameId, strings),
            }, (value) => widget.onSelect(TouchControl.values.byName(value))),
            TouchLayoutSlider(
              label: strings.touchEditorControlSize,
              value: placement.scale * 100,
              min: widget.catalog.minScale * 100,
              max: widget.catalog.maxScale * 100,
              divisions: 48,
              live: true,
              onChanged: widget.saving
                  ? null
                  : (value) => widget.onPlace(selected, scale: value / 100),
            ),
            ExpansionTile(
              key: const PageStorageKey('touch-control-position'),
              title: Text(strings.touchEditorControlPosition),
              tilePadding: EdgeInsets.zero,
              children: [
                for (final (label, horizontal) in [
                  (strings.touchEditorHorizontal, true),
                  (strings.touchEditorVertical, false),
                ])
                  TouchLayoutSlider(
                    label: label,
                    value:
                        (horizontal
                            ? placement.position.dx
                            : placement.position.dy) *
                        100,
                    min: 0,
                    max: 100,
                    divisions: 100,
                    live: true,
                    onChanged: widget.saving
                        ? null
                        : (value) => widget.onPlace(
                            selected,
                            position: horizontal
                                ? Offset(value / 100, placement.position.dy)
                                : Offset(placement.position.dx, value / 100),
                          ),
                  ),
              ],
            ),
          ],
        ),
      ],
    );
  }

  Widget _selectField(
    BuildContext context,
    String label,
    String value,
    Map<String, String> choices,
    ValueChanged<String> apply, {
    Set<String> disabled = const {},
  }) => Container(
    padding: const EdgeInsets.symmetric(vertical: 10),
    decoration: const BoxDecoration(
      border: Border(bottom: BorderSide(color: Color(0xff37383f))),
    ),
    child: Row(
      children: [
        SizedBox(
          width: 76,
          child: Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              height: 1.5,
            ),
          ),
        ),
        Expanded(
          child: LauncherSelect<String>(
            style: LauncherControl.style(context).copyWith(
              textStyle: WidgetStatePropertyAll(
                LauncherControl.label(context).copyWith(
                  fontSize: 13,
                  fontWeight: FontWeight.w400,
                  height: 1.5,
                ),
              ),
              foregroundColor: WidgetStatePropertyAll(
                Theme.of(context).colorScheme.onSurface,
              ),
              padding: const WidgetStatePropertyAll(
                EdgeInsets.symmetric(horizontal: 8),
              ),
              backgroundColor: const WidgetStatePropertyAll(Color(0xff17181b)),
              shape: WidgetStatePropertyAll(
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
            ),
            label: label,
            value: value,
            labels: choices,
            expand: true,
            disabledValues: disabled,
            onChanged: widget.saving
                ? null
                : (next) {
                    if (next != null) apply(next);
                  },
          ),
        ),
      ],
    ),
  );

  Widget _toggle(String label, bool selected, String name, {String? hint}) =>
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Row(
          children: [
            Expanded(child: Text(label)),
            if (hint != null)
              LauncherFieldHelp(
                label: '${context.strings.help} | $label',
                message: hint,
              ),
          ],
        ),
        value: selected,
        onChanged: widget.saving
            ? null
            : (value) => widget.onOption(name, value),
      );
}
