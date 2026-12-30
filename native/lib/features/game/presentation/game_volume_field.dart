import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';

const gameSettingsFieldPadding = EdgeInsetsDirectional.fromSTEB(48, 0, 16, 0);

class GameVolumeField extends StatefulWidget {
  const GameVolumeField({
    super.key,
    required this.label,
    required this.value,
    required this.save,
  });

  final String label;
  final int value;
  final Future<void> Function(int)? save;

  @override
  State<GameVolumeField> createState() => _GameVolumeFieldState();
}

class _GameVolumeFieldState extends State<GameVolumeField> {
  int? _dragging;
  int? _pointer;
  bool _canceled = false;
  Future<void> Function(int)? _startedSave;

  Future<void> _finish(double value) async {
    // Material ends a slider gesture on cancel or when scrolling wins too.
    // Keyboard and accessibility changes have no pointer to release.
    final save = _startedSave ?? widget.save;
    _startedSave = null;
    if (!_canceled && _pointer == null) {
      await save?.call(value.round());
    }
    if (mounted) setState(() => _dragging = null);
  }

  @override
  Widget build(BuildContext context) {
    final value = _dragging ?? widget.value;
    final slider = Semantics(
      label: widget.label,
      child: Listener(
        onPointerDown: (event) {
          if (_pointer != null || event.buttons != kPrimaryButton) return;
          _pointer = event.pointer;
        },
        onPointerUp: (event) {
          if (_pointer == event.pointer) _pointer = null;
        },
        onPointerCancel: (event) {
          if (_pointer != event.pointer) return;
          _pointer = null;
          _canceled = true;
          _startedSave = null;
          setState(() => _dragging = null);
        },
        child: Slider(
          value: value.toDouble(),
          max: 100,
          divisions: 100,
          semanticFormatterCallback: (value) => '${value.round()}%',
          onChangeStart: (_) {
            _canceled = false;
            // A receipt may refresh the profile before this gesture ends.
            _startedSave = widget.save;
          },
          onChanged: widget.save == null
              ? null
              : (value) => setState(() => _dragging = value.round()),
          onChangeEnd: widget.save == null ? null : _finish,
        ),
      ),
    );
    final amountStyle = DefaultTextStyle.of(context).style
        .copyWith(fontFeatures: const [FontFeature.tabularFigures()]);
    final amountWidth = TextPainter.computeWidth(
      text: TextSpan(text: '100%', style: amountStyle),
      textDirection: Directionality.of(context),
      textScaler: MediaQuery.textScalerOf(context),
      maxLines: 1,
    ).ceilToDouble();
    final amount = SizedBox(
      width: amountWidth < 44 ? 44 : amountWidth,
      child: Text(
        '$value%',
        textAlign: TextAlign.end,
        style: amountStyle,
        maxLines: 1,
        softWrap: false,
      ),
    );
    return Padding(
      padding: gameSettingsFieldPadding.add(
        const EdgeInsets.symmetric(vertical: 8),
      ),
      child: LayoutBuilder(
        builder: (_, constraints) {
          if (constraints.maxWidth >= 360) {
            return Row(
              children: [
                Expanded(child: Text(widget.label)),
                SizedBox(width: constraints.maxWidth * .48, child: slider),
                amount,
              ],
            );
          }
          final fontSize = amountStyle.fontSize ?? 14;
          if (MediaQuery.textScalerOf(context).scale(fontSize) >
              fontSize * 1.3) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(widget.label),
                Row(
                  spacing: 8,
                  children: [
                    Expanded(child: slider),
                    amount,
                  ],
                ),
              ],
            );
          }
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                spacing: 8,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(child: Text(widget.label)),
                  amount,
                ],
              ),
              slider,
            ],
          );
        },
      ),
    );
  }
}
