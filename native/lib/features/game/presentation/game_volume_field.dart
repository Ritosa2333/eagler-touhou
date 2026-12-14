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

  @override
  Widget build(BuildContext context) {
    final value = _dragging ?? widget.value;
    final slider = Semantics(
      label: widget.label,
      child: Slider(
        value: value.toDouble(),
        max: 100,
        divisions: 100,
        semanticFormatterCallback: (value) => '${value.round()}%',
        onChanged: widget.save == null
            ? null
            : (value) => setState(() => _dragging = value.round()),
        onChangeEnd: widget.save == null
            ? null
            : (value) async {
                await widget.save?.call(value.round());
                if (mounted) setState(() => _dragging = null);
              },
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
