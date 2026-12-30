import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';
import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/game/data/native_input.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_geometry.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late TouchPreferenceStore store;
  setUp(() {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    store = TouchPreferenceStore(KeyValueStore());
  });

  test('editor rows match the SDL safe area in both orientations', () async {
    final touch = await store.load('th10');
    // Same Android 1.5x viewports as tests/runtime/devices/native-touch.cpp.
    for (final (area, safe, origin, scale) in [
      (
        const Size(360, 640),
        const Rect.fromLTWH(8, 24, 344, 568),
        const Offset(14, 358),
        1.0,
      ),
      (
        const Size(640, 360),
        const Rect.fromLTWH(8, 24, 584, 328),
        const Offset(56, 84),
        1.0,
      ),
      (
        const Size(360, 640),
        const Rect.fromLTWH(8, 8, 344, 624),
        const Offset(14, 396),
        1.0,
      ),
      (
        const Size(640, 270),
        const Rect.fromLTWH(8, 24, 624, 198),
        const Offset(56, 30),
        186 / 228,
      ),
      (
        const Size(180, 640),
        const Rect.fromLTWH(8, 8, 164, 624),
        const Offset(14, 396),
        152 / 168,
      ),
    ]) {
      final orientation = area.height > area.width
          ? Orientation.portrait
          : Orientation.landscape;
      final template = touch.templates[orientation]!;
      final profile = responsiveTouchDefaults(template, area, safe);
      for (final (control, x, y, width, height) in [
        (TouchControl.fire, 0, 0, 64, 60),
        (TouchControl.focus, 0, 68, 136, 56),
        (TouchControl.bomb, 0, 132, 96, 96),
        (TouchControl.function, 104, 132, 64, 64),
      ]) {
        final box = touchControlRect(control, area, safe, template, profile);
        expect(box.left, closeTo(origin.dx + x * scale, .001));
        expect(box.top, closeTo(origin.dy + y * scale, .001));
        expect(box.width, closeTo(width * scale, .001));
        expect(box.height, closeTo(height * scale, .001));
      }
    }
  });

  test('joystick defaults separate both thumbs, practice and tools', () async {
    final touch = await store.load('th11');
    for (final (area, safe, bombCenter) in [
      (
        const Size(360, 640),
        const Rect.fromLTWH(8, 24, 344, 568),
        const Offset(226, 538),
      ),
      (
        const Size(640, 360),
        const Rect.fromLTWH(8, 24, 584, 328),
        const Offset(414, 264),
      ),
      (
        const Size(640, 270),
        const Rect.fromLTWH(8, 24, 624, 198),
        Offset(574 - 120 * 186 / 228, 30 + 180 * 186 / 228),
      ),
      (
        const Size(320, 640),
        const Rect.fromLTWH(8, 8, 304, 624),
        const Offset(186, 576),
      ),
      (
        const Size(180, 640),
        const Rect.fromLTWH(8, 24, 164, 568),
        Offset(14 + 48 * 152 / 168, 578 - (112 + 48) * 152 / 168),
      ),
    ]) {
      final orientation = area.height > area.width
          ? Orientation.portrait
          : Orientation.landscape;
      final template = touch.templates[orientation]!;
      final profile = responsiveTouchDefaults(
        template,
        area,
        safe,
        joystick: true,
      );
      final boxes = <Rect>[
        touchUtilityBounds(area, safe, magnifier: true, showSettings: true),
      ];
      for (final control in [
        TouchControl.escape,
        TouchControl.restart,
        TouchControl.joystick,
        TouchControl.fire,
        TouchControl.focus,
        TouchControl.bomb,
        TouchControl.function,
        TouchControl.thpracMenu,
      ]) {
        final box = touchControlRect(control, area, safe, template, profile);
        expect(
          safe.contains(box.topLeft) && safe.contains(box.bottomRight),
          isTrue,
        );
        expect(boxes.any(box.overlaps), isFalse, reason: '$area $control $box');
        if (control == TouchControl.bomb) {
          expect((box.center - bombCenter).distance, lessThan(.001));
        }
        boxes.add(box);
      }
    }
  });

  test('saved edge and default positions remain explicit', () async {
    final touch = await store.load('th10');
    final template = touch.templates[Orientation.portrait]!;
    final portrait = responsiveTouchDefaults(
      template,
      const Size(360, 640),
      const Rect.fromLTWH(8, 24, 344, 568),
    );
    final landscape = touch.templates[Orientation.landscape]!.defaultProfile;
    final edge = landscape.update(TouchControl.focus, (
      position: const Offset(1, 0),
      scale: 1.2,
      priority: 2,
    ));
    await store.saveLayouts('th10', {
      Orientation.portrait: portrait,
      Orientation.landscape: edge,
    });
    final saved = await store.load('th10');
    final config = saved.runtimeConfig(
      game: 'th10',
      preferences: {'touchEnabled': true},
      useGlobalSettings: true,
      locale: 'zh',
      density: 1.5,
      fireEnabled: true,
    );
    final profiles = config['profiles'] as Map;
    for (final orientation in Orientation.values) {
      expect(profiles[orientation.name]['custom'], isTrue);
      final controls = profiles[orientation.name]['controls'] as Map;
      final focus = controls['focus'] as Map;
      final expected = (orientation == Orientation.portrait ? portrait : edge)
          .controls[TouchControl.focus]!;
      expect(focus['x'], expected.position.dx);
      expect(focus['y'], expected.position.dy);
      expect(focus['scale'], expected.scale);
    }
  });
}
