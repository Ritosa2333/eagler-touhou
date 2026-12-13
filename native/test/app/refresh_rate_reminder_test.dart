import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import 'widget_test.dart' show fixture;

void main() {
  const channel = MethodChannel('touhouonline/native-game');
  testWidgets('Android warns once per lower ceiling, including 90 on 120', (
    tester,
  ) async {
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    addTearDown(() => debugDefaultTargetPlatformOverride = null);
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 640);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final messenger = tester.binding.defaultBinaryMessenger;
    List<int>? rates = [90, 120];
    var opened = 0;
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'refreshLimit') return rates;
      if (call.method == 'openDisplaySettings') opened++;
      return null;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));

    Future<void> resume() async {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
    }

    await tester.pumpWidget(fixture());
    await tester.pumpAndSettle();
    expect(find.textContaining('90 Hz'), findsOneWidget);
    expect(find.textContaining('120 Hz'), findsOneWidget);
    await tester.tap(find.text('去设置'));
    await tester.pumpAndSettle();
    expect(opened, 1);
    await resume();
    expect(find.byType(AlertDialog), findsNothing);
    rates = [60, 120];
    await resume();
    expect(find.textContaining('60 Hz'), findsOneWidget);
    rates = null;
    await resume();
    expect(find.byType(AlertDialog), findsNothing);
    rates = [60, 120];
    await resume();
    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();
    await resume();
    expect(find.byType(AlertDialog), findsNothing);
    rates = [60, 90];
    await resume();
    await tester.tap(find.text('不再提醒'));
    await tester.pumpAndSettle();
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(fixture());
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
  });
}
