import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';

final _utilityStyle = IconButton.styleFrom(
  fixedSize: const Size(44, 44),
  minimumSize: const Size(44, 44),
  maximumSize: const Size(44, 44),
  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
  backgroundColor: const Color(0xd118181b),
  foregroundColor: const Color(0xffe8e6e8),
  side: const BorderSide(color: Color(0x12ffffff)),
  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
);

class TouchUtilityPreview extends StatelessWidget {
  const TouchUtilityPreview({
    super.key,
    required this.focusMode,
    required this.magnifier,
  });
  final String focusMode;
  final bool magnifier;
  @override
  Widget build(BuildContext context) => Flex(
    direction: MediaQuery.orientationOf(context) == Orientation.portrait
        ? Axis.horizontal
        : Axis.vertical,
    textDirection: TextDirection.rtl,
    mainAxisSize: MainAxisSize.min,
    spacing: 8,
    children: [
      TouchHelpButton(focusMode: focusMode),
      for (final child in [
        const Icon(Icons.screen_rotation_outlined, size: 24),
        if (magnifier)
          Text(
            context.strings.touchEditorReset,
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
          ),
      ])
        IgnorePointer(
          child: IconButton.outlined(
            style: _utilityStyle,
            onPressed: () {},
            icon: child,
          ),
        ),
    ],
  );
}

/// The editor uses the same canonical help copy as the native game panel.
class TouchHelpButton extends StatelessWidget {
  const TouchHelpButton({super.key, required this.focusMode});
  final String focusMode;
  @override
  Widget build(BuildContext context) => IconButton.outlined(
    tooltip: context.strings.help,
    style: _utilityStyle,
    icon: const Icon(Icons.help_outline, size: 24),
    onPressed: () => showDialog<void>(
      context: context,
      animationStyle: LauncherControl.overlayMotion(context),
      builder: (_) => _TouchHelpDialog(focusMode: focusMode),
    ),
  );
}

class _TouchHelpDialog extends StatefulWidget {
  const _TouchHelpDialog({required this.focusMode});
  final String focusMode;
  @override
  State<_TouchHelpDialog> createState() => _TouchHelpDialogState();
}

class _TouchHelpDialogState extends State<_TouchHelpDialog> {
  late final _messages = rootBundle
      .loadString('assets/touch_messages.json')
      .then((value) => jsonDecode(value) as Map<String, dynamic>);
  int? _expanded = 1;
  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _messages,
    builder: (context, snapshot) {
      if (!snapshot.hasData) {
        return const Center(child: CircularProgressIndicator());
      }
      final messages =
          snapshot.data![bundledLanguage(Localizations.localeOf(context))]
              as Map;
      String t(String key) => messages[key] as String;
      Widget paragraph(String key) => Padding(
        padding: const EdgeInsets.only(bottom: 20),
        child: Text(t(key)),
      );
      Widget bullet(String key, {bool last = false}) => Padding(
        padding: EdgeInsets.only(bottom: last ? 20 : 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SizedBox(
              width: 16,
              height: 28,
              child: Align(
                alignment: Alignment.centerLeft,
                child: Icon(Icons.circle, size: 4, color: Color(0xe6ececef)),
              ),
            ),
            Expanded(child: Text(t(key))),
          ],
        ),
      );
      Widget heading(String key, {bool first = false}) => Padding(
        padding: EdgeInsets.only(top: first ? 0 : 12, bottom: 12),
        child: Text(
          t(key),
          style: const TextStyle(
            fontSize: 20,
            height: 1.6,
            fontWeight: FontWeight.w600,
          ),
        ),
      );
      Widget keys() => LayoutBuilder(
        builder: (context, constraints) => Column(
          children: [
            for (final entry in {
              t('help_arrowKeys'): 'help_moveSelect',
              'Z': 'help_fireConfirm',
              'X': 'help_bombCancel',
              'Shift': 'help_focusMove',
              'Esc': 'help_pauseBack',
              'Ctrl': 'help_skipDialogue',
            }.entries)
              Container(
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: const BoxDecoration(
                  border: Border(bottom: BorderSide(color: Color(0xff37383f))),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    SizedBox(
                      width: math.max(96, constraints.maxWidth * .28) + 12,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xff28292e),
                            border: Border.all(color: const Color(0xff37383f)),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            entry.key,
                            style: const TextStyle(
                              fontSize: 13,
                              height: 1.7,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ),
                    ),
                    Expanded(child: Text(t(entry.value))),
                  ],
                ),
              ),
          ],
        ),
      );
      final sections = [
        [
          const SizedBox(height: 20),
          paragraph('help_gameControlsIntro'),
          keys(),
          const SizedBox(height: 16),
          paragraph('help_gameControlsNote'),
        ],
        [
          heading('help_inGame', first: true),
          paragraph('help_touchMove'),
          paragraph(switch (widget.focusMode) {
            'two-finger' => 'help_focusTwoFingerSummary',
            'toggle-button' => 'help_focusToggleSummary',
            _ => 'help_focusHoldSummary',
          }),
          heading('help_menu'),
          bullet('help_slideConfirm'),
          bullet('help_twoFingerBack', last: true),
          heading('help_dialogue'),
          paragraph('help_dialogueControls'),
        ],
        [
          paragraph('help_turnPhone'),
          paragraph('help_systemRotate'),
          paragraph('help_rotateVaries'),
          heading('help_autoRotate'),
          paragraph('help_autoRotateStep'),
        ],
        [
          paragraph('help_thpracIntro'),
          paragraph('touch_cheatsAndSettings'),
          paragraph('help_thpracMobilePanels'),
          paragraph('help_thpracReplayMobile'),
        ],
      ];
      final titles = [
        t('help_gameControls'),
        t('help_touchControls'),
        t('help_manualLandscape'),
        'thprac',
      ];
      final size = MediaQuery.sizeOf(context);
      return Dialog(
        backgroundColor: const Color(0xff1f2024),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: const BorderSide(color: Color(0xff37383f)),
        ),
        insetPadding: const EdgeInsets.symmetric(horizontal: 12),
        child: SizedBox(
          width: math.min(650, size.width - 24),
          height: math.min(720, size.height * (size.width <= 600 ? .92 : .88)),
          child: DefaultTextStyle(
            style: Theme.of(context).textTheme.bodyMedium!.copyWith(
              fontSize: 16,
              height: 1.75,
              fontWeight: FontWeight.w400,
              color: const Color(0xe6ececef),
            ),
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(21, 10, 21, 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          t('help_title'),
                          style: const TextStyle(
                            fontSize: 16,
                            height: 1.4,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      IconButton(
                        style: IconButton.styleFrom(
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          minimumSize: const Size.square(44),
                          maximumSize: const Size.square(44),
                        ),
                        tooltip: t('help_close'),
                        onPressed: () => Navigator.pop(context),
                        icon: const Icon(Icons.close, size: 18),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                Expanded(
                  child: SingleChildScrollView(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 21),
                      child: Column(
                        children: [
                          for (var i = 0; i < sections.length; i++) ...[
                            InkWell(
                              onTap: () => setState(
                                () => _expanded = _expanded == i ? null : i,
                              ),
                              child: SizedBox(
                                height: 44,
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        titles[i],
                                        style: const TextStyle(
                                          fontSize: 15,
                                          height: 1.45,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                    Icon(
                                      _expanded == i
                                          ? Icons.keyboard_arrow_up
                                          : Icons.keyboard_arrow_down,
                                      size: 18,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            if (_expanded == i)
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: sections[i],
                              ),
                            const Divider(height: 1),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}
