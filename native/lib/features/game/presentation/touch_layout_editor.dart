import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/shared/ui/launcher_theme.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_preview.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_geometry.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_workbench.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_fields.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_utilities.dart';
import 'package:touhouonline/features/game/data/touch_preferences.dart';

class TouchLayoutEditor extends StatefulWidget {
  static Future<void> show(BuildContext entry, WidgetBuilder builder) async {
    await showDialog<void>(
      context: entry,
      animationStyle: LauncherControl.overlayMotion(entry),
      barrierDismissible: false,
      builder: builder,
    );
    if (entry.mounted) {
      await Scrollable.ensureVisible(
        entry,
        alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
      );
    }
  }

  const TouchLayoutEditor({
    super.key,
    required this.game,
    required this.store,
    this.restrictsMovement = false,
    this.onMovementChanged,
    this.magnifierEnabled = false,
  });

  final Game game;
  final TouchPreferenceStore store;
  final bool restrictsMovement;
  final VoidCallback? onMovementChanged;
  final bool magnifierEnabled;

  @override
  State<TouchLayoutEditor> createState() => _TouchLayoutEditorState();
}

class _TouchLayoutEditorState extends State<TouchLayoutEditor>
    with WidgetsBindingObserver {
  late Future<TouchConfiguration> _initial = _load();
  Future<TouchConfiguration> _load() async {
    _panelPositions.addAll(await widget.store.interface.windows());
    return widget.store.load(widget.game.id);
  }

  late Orientation _orientation;
  Orientation? _screenOrientation;
  TouchConfiguration? _configuration;
  TouchOptions? _editedOptions;
  Map<Orientation, TouchProfile> _saved = {};
  final _draft = <Orientation, TouchProfile>{};
  TouchControl? _selected;
  bool _previewOnly = false;
  final _panelPositions = <Orientation, Offset>{};
  bool _adjustingViewport = false;
  double? _sensitivityDraft;
  double? _opacityDraft;
  bool _saving = false;
  bool _confirming = false;
  bool _requestingRotation = false;
  bool _ownsRotation = false;
  String? _feedback;

  bool get _fighting => widget.game.id == 'th075';
  bool get _dirty =>
      _draft.length != _saved.length ||
      _draft.entries.any((entry) => !entry.value.matches(_saved[entry.key]));

  TouchTemplate get _template => _configuration!.templates[_orientation]!;
  TouchProfile get _defaults {
    if (widget.game.id != 'th10') return _template.defaultProfile;
    final size = MediaQuery.sizeOf(context);
    return responsiveTouchDefaults(
      _template,
      size,
      touchSafeArea(context, size),
    );
  }

  TouchProfile get _profile => _draft[_orientation] ?? _defaults;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (defaultTargetPlatform == TargetPlatform.android) {
      unawaited(
        SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky),
      );
    }
  }

  @override
  void didChangeMetrics() => setState(() {});

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final screen = MediaQuery.orientationOf(context);
    if (_screenOrientation == screen) return;
    _screenOrientation = screen;
    _showOrientation(screen);
  }

  void _showOrientation(Orientation value) {
    _orientation = value;
    _adjustingViewport = false;
    _sensitivityDraft = null;
    _feedback = null;
  }

  Future<void> _rotateScreen(Orientation target) async {
    setState(() {
      _requestingRotation = true;
      _feedback = null;
    });
    _ownsRotation = true;
    try {
      await SystemChrome.setPreferredOrientations(
        target == Orientation.landscape
            ? const [
                DeviceOrientation.landscapeLeft,
                DeviceOrientation.landscapeRight,
              ]
            : const [DeviceOrientation.portraitUp],
      );
    } on Exception {
      if (mounted) {
        setState(() => _feedback = context.strings.touchEditorRotationFailed);
      }
    } finally {
      if (mounted) setState(() => _requestingRotation = false);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (defaultTargetPlatform == TargetPlatform.android) {
      unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
    }
    if (_ownsRotation) {
      unawaited(
        SystemChrome.setPreferredOrientations([]).catchError(
          (Object error) => FlutterError.reportError(
            FlutterErrorDetails(exception: error, library: 'touch layout'),
          ),
        ),
      );
    }
    super.dispose();
  }

  void _edit(TouchProfile next) {
    if (_saving) return;
    setState(() {
      if (next.matches(_defaults)) {
        _draft.remove(_orientation);
      } else {
        _draft[_orientation] = next;
      }
      _feedback = null;
    });
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      // Save the visible authored defaults too, just as Web does. Reopening
      // the editor must preview the exact profile sent to the game.
      final layouts = {..._draft, _orientation: _profile};
      await widget.store.saveLayouts(widget.game.id, layouts);
      _draft
        ..clear()
        ..addAll(layouts);
      if (!mounted) return;
      setState(() {
        _saved = {..._draft};
        _feedback = context.strings.touchEditorSaved;
      });
    } on Exception {
      if (mounted) {
        setState(() => _feedback = context.strings.touchEditorSaveFailed);
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _changeOption(String name, Object value) async {
    if (_saving ||
        widget.restrictsMovement &&
            name == 'touchMovementMode' &&
            value == 'touch-unlimited') {
      return;
    }
    setState(() {
      _saving = true;
      _feedback = null;
    });
    try {
      final options = await widget.store.setOption(widget.game.id, name, value);
      if (!mounted) return;
      setState(() => _editedOptions = options);
      if (name == 'touchMovementMode') widget.onMovementChanged?.call();
    } on Exception {
      if (mounted) {
        setState(() => _feedback = context.strings.touchEditorOptionsFailed);
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _exit() async {
    if (_saving || _confirming || ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    if (_adjustingViewport) {
      setState(() => _adjustingViewport = false);
      return;
    }
    if (_dirty) {
      _confirming = true;
      final discard = await showDialog<bool>(
        context: context,
        animationStyle: LauncherControl.overlayMotion(context),
        builder: (context) {
          final strings = context.strings;
          return AlertDialog(
            scrollable: true,
            title: Text(strings.touchEditorDiscardTitle),
            content: Text(strings.touchEditorDiscardBody),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(false),
                child: Text(strings.touchEditorContinue),
              ),
              FilledButton(
                onPressed: () => Navigator.of(context).pop(true),
                child: Text(strings.touchEditorDiscard),
              ),
            ],
          );
        },
      );
      _confirming = false;
      if (!mounted || discard != true) return;
    }
    if (mounted) Navigator.of(context).pop();
  }

  List<TouchControl> _visible(TouchOptions options) => [
    TouchControl.escape,
    if (_fighting || options.focus != 'two-finger') TouchControl.focus,
    TouchControl.fire,
    TouchControl.bomb,
    if (options.joystick) TouchControl.joystick,
    if (options.restart) TouchControl.restart,
    if (_fighting ||
        _configuration!.catalog.functionGames.contains(widget.game.id))
      TouchControl.function,
    if (options.thprac) TouchControl.thpracMenu,
  ];

  void _select(TouchControl control) {
    if (_saving) return;
    setState(() => _selected = control);
    final controls = _profile.controls;
    final ordered = controls.keys.toList()
      ..sort((a, b) => controls[a]!.priority.compareTo(controls[b]!.priority));
    if (ordered.last == control) return;
    ordered.remove(control);
    ordered.add(control);
    _edit(
      TouchProfile({
        for (final (position, key) in ordered.indexed)
          key: (
            position: controls[key]!.position,
            scale: controls[key]!.scale,
            priority: position.toDouble(),
          ),
      }, viewportX: _profile.viewportX),
    );
  }

  void _place(TouchControl control, {Offset? position, double? scale}) {
    final profile = _profile;
    final previous = profile.controls[control]!;
    final area = MediaQuery.sizeOf(context);
    final safe = touchSafeArea(context, area);
    final catalog = _configuration!.catalog;
    final nextScale = (scale ?? previous.scale).clamp(
      catalog.minScale,
      catalog.maxScale,
    );
    final draft = profile.update(control, (
      position: position ?? previous.position,
      scale: nextScale,
      priority: previous.priority,
    ));
    final rect = touchControlRect(control, area, safe, _template, draft);
    _edit(
      profile.update(control, (
        position: Offset(
          (rect.center.dx - safe.left) / safe.width,
          (rect.center.dy - safe.top) / safe.height,
        ),
        scale: nextScale,
        priority: previous.priority,
      )),
    );
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final family = Localizations.localeOf(context).languageCode == 'ja'
        ? 'Touch Noto JP'
        : 'Touch Noto SC';
    final outer = Theme.of(context);
    final colors = const ColorScheme.dark(
      primary: Color(0xffe3e3e6),
      onPrimary: Color(0xff171719),
      primaryContainer: Color(0xff35363d),
      onPrimaryContainer: Color(0xffececef),
      secondary: Color(0xffe3e3e6),
      onSecondary: Color(0xff171719),
      secondaryContainer: Color(0xff35363d),
      onSecondaryContainer: Color(0xffececef),
      surface: Color(0xff1f2024),
      onSurface: Color(0xffececef),
      outline: Color(0xff555762),
      outlineVariant: Color(0xff37383f),
      onSurfaceVariant: Color(0xffb0b0b9),
    );
    return PopScope(
      canPop: !_dirty && !_saving && !_adjustingViewport,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _exit();
      },
      child: Theme(
        data: launcherTheme(
          brightness: Brightness.dark,
          fonts: (family: family, fallback: const []),
          pageTransitions: outer.pageTransitionsTheme,
          navigationBarHeight: outer.navigationBarTheme.height ?? 80,
          colorScheme: colors,
        ),
        child: Dialog.fullscreen(
          backgroundColor: Colors.black,
          child: CallbackShortcuts(
            bindings: {const SingleActivator(LogicalKeyboardKey.escape): _exit},
            child: Focus(
              autofocus: true,
              child: FutureBuilder<TouchConfiguration>(
                future: _initial,
                builder: (context, snapshot) {
                  if (snapshot.hasError) {
                    return Center(
                      child: OutlinedButton.icon(
                        onPressed: () => setState(
                          () => _initial = widget.store.load(widget.game.id),
                        ),
                        icon: const Icon(Icons.refresh),
                        label: Text(strings.touchEditorRead),
                      ),
                    );
                  }
                  if (snapshot.data case final configuration?) {
                    if (_configuration == null) {
                      _configuration = configuration;
                      _saved = configuration.layouts;
                      _draft.addAll(_saved);
                    }
                    return _editor(
                      context,
                      _editedOptions ?? configuration.options,
                    );
                  }
                  return const Center(child: CircularProgressIndicator());
                },
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _editor(BuildContext context, TouchOptions options) {
    final strings = context.strings;
    final secondaryStyle = LauncherControl.style(context).copyWith(
      foregroundColor: WidgetStatePropertyAll(
        Theme.of(context).colorScheme.onSurface,
      ),
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(horizontal: 12),
      ),
    );
    final visible = _visible(options);
    final selected = visible.contains(_selected)
        ? _selected!
        : visible.reduce(
            (a, b) =>
                _profile.controls[a]!.priority >= _profile.controls[b]!.priority
                ? a
                : b,
          );
    final display = View.of(context).display;
    final canRotate =
        defaultTargetPlatform == TargetPlatform.android &&
        display.size.shortestSide / display.devicePixelRatio < 600;
    return LayoutBuilder(
      builder: (context, constraints) {
        final size = constraints.biggest;
        final safe = touchSafeArea(context, size);
        final showRuntimeSettings = const {
          'th08',
          'th09',
          'th10',
        }.contains(widget.game.id);
        final (
          :panelWidth,
          :maximumHeight,
          :rangeX,
          :rangeY,
          :panelPosition,
        ) = touchWorkbenchGeometry(
          size,
          _orientation,
          _previewOnly,
          _panelPositions[_orientation],
        );
        final rotation = _orientation == Orientation.portrait
            ? Orientation.landscape
            : Orientation.portrait;
        return Stack(
          children: [
            Positioned.fill(
              child: TouchLayoutPreview(
                game: widget.game,
                options: options,
                template: _template,
                profile: _profile,
                safeArea: safe,
                controls: visible,
                selected: selected,
                opacity: (_opacityDraft ?? options.opacity) / 100,
                adjustingViewport: _adjustingViewport,
                sensitivity: options.joystick || _adjustingViewport
                    ? null
                    : (_sensitivityDraft ?? options.sensitivity) / 100,
                onSelect: _select,
                onMove: (control, delta) => _place(
                  control,
                  position: _profile.controls[control]!.position + delta,
                ),
                onResize: (control, delta) => _place(
                  control,
                  scale: _profile.controls[control]!.scale + delta,
                ),
                onViewport: (delta) =>
                    _edit(_profile.moveViewport(_profile.viewportX + delta)),
                utilities: TouchUtilityPreview(
                  magnifier: widget.magnifierEnabled,
                  showSettings: showRuntimeSettings,
                ),
                reserved: touchUtilityBounds(
                  size,
                  safe,
                  magnifier: widget.magnifierEnabled,
                  showSettings: showRuntimeSettings,
                ),
              ),
            ),
            if (_adjustingViewport)
              Positioned(
                left: 16,
                right: 16,
                bottom: 16,
                child: Center(
                  child: FilledButton(
                    onPressed: () => setState(() => _adjustingViewport = false),
                    child: Text(strings.touchEditorFinishAdjust),
                  ),
                ),
              )
            else
              TouchLayoutWorkbench(
                panelPosition: panelPosition,
                panelWidth: panelWidth,
                maximumHeight: maximumHeight,
                orientation: _orientation,
                collapsed: _previewOnly,
                busy: _saving,
                feedback: _feedback,
                onMoveDelta: (delta) => setState(() {
                  final current =
                      _panelPositions[_orientation] ??
                      Offset(
                        rangeX == 0 ? 0.5 : (panelPosition.dx - 16) / rangeX,
                        rangeY == 0 ? 0.5 : (panelPosition.dy - 16) / rangeY,
                      );
                  _panelPositions[_orientation] = Offset(
                    rangeX == 0
                        ? 0.5
                        : (current.dx + delta.dx / rangeX).clamp(0, 1),
                    rangeY == 0
                        ? 0.5
                        : (current.dy + delta.dy / rangeY).clamp(0, 1),
                  );
                }),
                onMoveEnd: () async {
                  try {
                    await widget.store.interface.saveWindows({
                      ..._panelPositions,
                    });
                  } on Exception {
                    if (mounted) {
                      setState(
                        () => _feedback = context.strings.touchEditorSaveFailed,
                      );
                    }
                  }
                },
                onToggle: () => setState(() => _previewOnly = !_previewOnly),
                onSave: _save,
                onExit: _exit,
                body: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 4),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        if (canRotate)
                          Tooltip(
                            message: rotation == Orientation.landscape
                                ? strings.touchEditorRotateLandscape
                                : strings.touchEditorRotatePortrait,
                            child: OutlinedButton(
                              style: secondaryStyle,
                              onPressed: _saving || _requestingRotation
                                  ? null
                                  : () => _rotateScreen(rotation),
                              child: Text(
                                rotation == Orientation.landscape
                                    ? strings.touchEditorRotateLandscape
                                    : strings.touchEditorRotatePortrait,
                              ),
                            ),
                          ),
                        OutlinedButton(
                          style: secondaryStyle,
                          onPressed: _saving ? null : _resetDirection,
                          child: Text(strings.touchEditorRestore),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      strings.touchSharedLayout,
                      style: const TextStyle(
                        fontSize: 11,
                        height: 1.5,
                        color: Color(0xffb0b0b9),
                      ),
                    ),
                    const Padding(
                      padding: EdgeInsets.only(top: 12),
                      child: Divider(height: 1, thickness: 1),
                    ),
                    TouchLayoutFields(
                      gameId: widget.game.id,
                      options: options,
                      profile: _profile,
                      catalog: _configuration!.catalog,
                      visible: visible,
                      selected: selected,
                      saving: _saving,
                      restrictsMovement: widget.restrictsMovement,
                      onOption: _changeOption,
                      onSelect: _select,
                      onPlace: _place,
                      onSensitivityPreview: (value) =>
                          setState(() => _sensitivityDraft = value),
                      onOpacityPreview: (value) =>
                          setState(() => _opacityDraft = value),
                    ),
                    const Divider(height: 24),
                    Text(
                      strings.touchViewportHint,
                      style: const TextStyle(
                        fontSize: 11,
                        color: Color(0xffb0b0b9),
                      ),
                    ),
                    Row(
                      children: [
                        Expanded(
                          child: TextButton(
                            onPressed: _saving
                                ? null
                                : () =>
                                      setState(() => _adjustingViewport = true),
                            child: Text(strings.touchEditorAdjust),
                          ),
                        ),
                        IconButton.outlined(
                          tooltip: strings.touchEditorResetViewport,
                          onPressed: _saving
                              ? null
                              : () => _edit(_profile.moveViewport(0)),
                          icon: const Icon(Icons.center_focus_strong, size: 18),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }

  Future<void> _resetDirection() async {
    final strings = context.strings;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(strings.touchEditorRestore),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(strings.touchEditorContinue),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(strings.touchEditorRestore),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) _edit(_defaults);
  }
}
