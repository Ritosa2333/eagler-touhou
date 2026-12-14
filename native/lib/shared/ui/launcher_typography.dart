import 'package:material_ui/material_ui.dart';

/// The launcher's text roles, sized from the design scale rather than from
/// Material's component defaults.
enum LauncherTextStyle {
  title2(22, 28, emphasizedWeight: FontWeight.w700),
  headline(17, 22, weight: FontWeight.w600),
  body(17, 22),
  subheadline(15, 20),
  footnote(13, 18);

  const LauncherTextStyle(
    this.size,
    this.leading, {
    this.weight = FontWeight.w400,
    this.emphasizedWeight = FontWeight.w600,
  });

  final double size;
  final double leading;
  final FontWeight weight;
  final FontWeight emphasizedWeight;

  TextStyle of(BuildContext context, {bool emphasized = false}) {
    final theme = Theme.of(context);
    final font = theme.textTheme.bodyMedium;
    return TextStyle(
      inherit: false,
      color: theme.colorScheme.onSurface,
      decoration: TextDecoration.none,
      decorationColor: theme.colorScheme.onSurface,
      fontFamily: font?.fontFamily,
      fontFamilyFallback: font?.fontFamilyFallback,
      textBaseline: TextBaseline.alphabetic,
      leadingDistribution: TextLeadingDistribution.even,
      fontSize: size,
      height: leading / size,
      fontWeight: emphasized ? emphasizedWeight : weight,
      letterSpacing: 0,
    );
  }
}

TextStyle launcherSectionTitle(BuildContext context) =>
    Theme.of(context).textTheme.titleMedium!.copyWith(
      fontSize: 19,
      fontWeight: FontWeight.w700,
      letterSpacing: 0,
      height: 1.4,
      leadingDistribution: TextLeadingDistribution.even,
    );
