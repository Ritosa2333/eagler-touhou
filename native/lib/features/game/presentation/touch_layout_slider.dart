import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_field_help.dart';

class TouchLayoutSlider extends StatefulWidget {
  const TouchLayoutSlider({
    super.key,
    required this.label,
    required this.value,
    required this.min,
    required this.max,
    required this.divisions,
    required this.onChanged,
    this.onPreview,
    this.live = false,
    this.hint,
  });

  final String label;
  final String? hint;
  final double value;
  final double min;
  final double max;
  final int divisions;
  final ValueChanged<double>? onChanged;
  final ValueChanged<double?>? onPreview;
  final bool live;

  @override
  State<TouchLayoutSlider> createState() => TouchLayoutSliderState();
}

class TouchLayoutSliderState extends State<TouchLayoutSlider> {
  double? _preview;
  int? _pointer;
  bool _canceled = false;

  void _previewValue(double? value) {
    setState(() => _preview = value);
    widget.onPreview?.call(value);
  }

  @override
  Widget build(BuildContext context) {
    final value = _preview ?? widget.value;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Row(
                children: [
                  Flexible(child: Text(widget.label)),
                  if (widget.hint != null)
                    LauncherFieldHelp(
                      label: '${context.strings.help} | ${widget.label}',
                      message: widget.hint!,
                    ),
                ],
              ),
            ),
            Text('${value.round()}%'),
          ],
        ),
        Semantics(
          label: widget.label,
          child: Listener(
            onPointerDown: (event) {
              if (_pointer != null || event.buttons != kPrimaryButton) return;
              _pointer = event.pointer;
              _canceled = false;
            },
            onPointerUp: (event) {
              if (_pointer == event.pointer) _pointer = null;
            },
            onPointerCancel: (event) {
              if (_pointer != event.pointer) return;
              _pointer = null;
              _canceled = true;
              _previewValue(null);
            },
            child: Slider(
              key: ValueKey(widget.label),
              value: value,
              min: widget.min,
              max: widget.max,
              divisions: widget.divisions,
              semanticFormatterCallback: (value) => '${value.round()}%',
              onChangeStart: widget.onChanged == null || widget.live
                  ? null
                  : (_) => _canceled = false,
              onChanged: widget.onChanged == null
                  ? null
                  : (next) {
                      if (widget.live) {
                        widget.onChanged!(next);
                      } else {
                        _previewValue(next);
                      }
                    },
              onChangeEnd: widget.onChanged == null || widget.live
                  ? null
                  : (next) {
                      // Material also ends the interaction when a scroll wins.
                      final canceled = _canceled || _pointer != null;
                      _canceled = false;
                      _previewValue(null);
                      if (!canceled && next != widget.value) {
                        widget.onChanged!(next);
                      }
                    },
            ),
          ),
        ),
      ],
    );
  }
}
