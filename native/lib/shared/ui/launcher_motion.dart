import 'package:flutter/physics.dart';
import 'package:flutter/widgets.dart';

/// The launcher's motion tokens and the spring helpers the shared surfaces use.
abstract final class LauncherMotion {
  static const fadeTabDuration = Duration(milliseconds: 220);
  static const fadeTabCurve = Curves.easeInOut;

  static const unfoldDuration = Duration(milliseconds: 367);

  /// UIKit's critically damped unfold spring, a 0.25 s response.
  static const unfoldSpring = SpringDescription(
    mass: 1,
    stiffness: 631.65,
    damping: 50.27,
  );

  static final chevronTurns = Tween<double>(begin: -0.25, end: 0);
  static final unfoldCurve = LauncherSpringCurve(
    unfoldSpring,
    seconds: unfoldDuration.inMicroseconds / Duration.microsecondsPerSecond,
  );

  static const _tolerance = Tolerance(distance: 1e-3, velocity: 0.03);

  /// Moves [controller] toward [open] from where it stands and as fast as it
  /// moves, so a tap during the motion turns it around without a jolt.
  static void run(
    AnimationController controller, {
    required bool open,
    bool animate = true,
  }) {
    final target = open ? 1.0 : 0.0;
    if (!controller.isAnimating && controller.value == target) {
      return;
    }
    // Without motion it still runs, from the target: setting the value alone
    // reports no status when it lands on the one a new controller starts with.
    final simulation = SpringSimulation(
      unfoldSpring,
      animate ? controller.value : target,
      target,
      animate ? controller.velocity : 0,
      snapToEnd: true,
      tolerance: _tolerance,
    );
    open
        ? controller.animateWith(simulation)
        : controller.animateBackWith(simulation);
  }
}

/// Plays [spring] over the first [seconds] and eases the residual to 1.
class LauncherSpringCurve extends Curve {
  LauncherSpringCurve(SpringDescription spring, {required this.seconds})
    : _simulation = SpringSimulation(spring, 0, 1, 0);

  final double seconds;
  final SpringSimulation _simulation;

  late final double _residual = 1 - _simulation.x(seconds);

  @override
  double transformInternal(double t) =>
      _simulation.x(t * seconds) + _residual * t;
}
