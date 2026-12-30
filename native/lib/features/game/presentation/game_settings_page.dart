import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/game/data/external_midi.dart';
import 'package:touhouonline/features/game/presentation/game_detail.dart';
import 'package:touhouonline/features/game/presentation/game_files_panel.dart';
import 'package:touhouonline/features/game/presentation/game_input_dialog.dart';
import 'package:touhouonline/features/game/presentation/game_launcher.dart';
import 'package:touhouonline/features/game/data/game_preferences.dart';
import 'package:touhouonline/features/game/data/game_user_files.dart';
import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/app/launcher_navigation.dart';
import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/ui/launcher_controls.dart';
import 'package:touhouonline/features/game/presentation/touch_layout_editor.dart';
import 'package:touhouonline/features/appearance/presentation/launcher_preferences.dart';
import 'package:touhouonline/features/room/presentation/room_session.dart';
import 'package:touhouonline/features/game/presentation/game_settings_controller.dart';
import 'package:touhouonline/features/game/presentation/game_volume_field.dart';

class GameSettingsPage extends StatefulWidget {
  const GameSettingsPage({
    super.key,
    required this.game,
    required this.multiplayer,
    required this.store,
    required this.files,
    required this.launchService,
    required this.launcherPreferences,
    this.onBack,
    this.room,
  });

  final Game game;
  final bool multiplayer;
  final GamePreferenceStore store;
  final GameUserFiles files;
  final GameLaunchService launchService;
  final LauncherPreferences launcherPreferences;
  final VoidCallback? onBack;
  final RoomSession? room;

  @override
  State<GameSettingsPage> createState() => _GameSettingsPageState();
}

class _GameSettingsPageState extends State<GameSettingsPage> {
  late final _controller = GameSettingsController(
    game: widget.game,
    multiplayer: widget.multiplayer,
    store: widget.store,
    room: widget.room,
    readVoice: widget.launcherPreferences.readQuickChatVolume,
    saveVoice: widget.launcherPreferences.setQuickChatVolume,
  )..addListener(_changed);

  void _changed() {
    if (mounted) setState(() {});
  }

  String get _parent =>
      gamePath(widget.game.id, multiplayer: widget.multiplayer);

  @override
  void didUpdateWidget(GameSettingsPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    _controller
      ..game = widget.game
      ..multiplayer = widget.multiplayer
      ..store = widget.store
      ..room = widget.room;
  }

  @override
  void dispose() {
    _controller
      ..removeListener(_changed)
      ..dispose();
    super.dispose();
  }

  Future<void> _save(
    GamePreferences settings,
    String name,
    Object value, {
    bool activeSlider = false,
  }) async {
    final saved = await _controller.save(
      settings,
      name,
      value,
      activeSlider: activeSlider,
    );
    if (!saved && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.strings.gameSaveSettingsFailed)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final game = widget.game;
    return Column(
      children: [
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 752),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(10, 10, 16, 0),
              child: Row(
                spacing: 2,
                children: [
                  BackButton(
                    onPressed:
                        widget.onBack ??
                        () => closeLauncherPage(context, _parent),
                  ),
                  Expanded(
                    child: Semantics(
                      header: true,
                      label: context.strings.gameSettings,
                      child: GameHeading(
                        game: game,
                        coverSize: 52,
                        small: true,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        Expanded(
          child: FutureBuilder<GamePreferences>(
            future: _controller.initial,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Center(
                  child: OutlinedButton.icon(
                    onPressed: _controller.reload,
                    icon: const Icon(Icons.refresh),
                    label: Text(context.strings.gameReadSettings),
                  ),
                );
              }
              final settings = _controller.updated ?? snapshot.data;
              if (settings == null) {
                return const Center(child: CircularProgressIndicator());
              }
              return _groups(game, settings);
            },
          ),
        ),
      ],
    );
  }

  Future<GameLaunchStatus?> _playReplay(BuildContext dialog, File file) =>
      widget.launchService.start(
        widget.game,
        multiplayer: widget.multiplayer,
        isActive: () => dialog.mounted,
        replayFile: file,
      );

  Widget _groups(Game game, GamePreferences preferences) {
    final files = widget.files.workspace(
      game,
      multiplayer: widget.multiplayer,
      language: preferences.values['language'] as String,
    );
    final layout = game.settings;
    bool has(GameToggle toggle) => preferences.values.containsKey(toggle.name);
    const player = GameToggle.playerFrontBuffer;
    const visibility = GameToggle.multiplayerLocalPlayerVisibility;
    final android = defaultTargetPlatform == TargetPlatform.android;
    final multi = widget.multiplayer;
    final music = GamePreferences.musicModes(game, multiplayer: multi);
    final strings = context.strings;
    final compact = MediaQuery.sizeOf(context).width <= launcherCompactWidth;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    const adaptive = GameToggle.adaptivePacing;
    const front = GameToggle.fullFrontBuffer;
    final direct = preferences.enabled(front);
    final high = !preferences.enabled(GameToggle.frameLimit60Enabled);
    final entries = [
      (
        'display',
        strings.gameDisplaySettings,
        LucideIcons.monitor,
        [
          if (has(GameToggle.frameLimit60Enabled))
            _switch(
              preferences,
              GameToggle.frameLimit60Enabled,
              android ? strings.gameHighFrameRate : strings.gameHighRefresh,
              inverted: true,
              description: android
                  ? strings.gameHighFrameRateHint
                  : strings.gameHighRefreshHint,
            ),
          if (high && has(adaptive) && !direct)
            _switch(preferences, adaptive, strings.gameLatencyAdaptive),
          if (has(front))
            _switch(
              preferences,
              front,
              strings.gameLatencyFront,
              description: direct ? strings.gameLatencyFrontHint : null,
            ),
          if (has(player) && !direct)
            _switch(preferences, player, strings.gamePlayerFrontBuffer),
          if (android && has(GameToggle.vsyncEnabled))
            _switch(preferences, GameToggle.vsyncEnabled, strings.gameVsync),
          if (has(GameToggle.refreshRateCompatibility))
            _switch(
              preferences,
              GameToggle.refreshRateCompatibility,
              strings.gameRefreshCompatibility,
              description: strings.gameRefreshCompatibilityHint,
            ),
          if (layout.renderScales.isNotEmpty)
            _choice<int>(
              preferences,
              name: 'renderScale',
              label: strings.gameRenderResolution,
              options: {
                for (final scale in layout.renderScales)
                  scale: '${640 * scale} × ${480 * scale}',
              },
            ),
          if (layout.languages.length > 1)
            _choice<String>(
              preferences,
              name: 'language',
              label: strings.gameLanguage,
              options: {
                for (final pack in layout.languages) pack.id: pack.title,
              },
              description: _languagePackSize(layout, preferences),
            ),
          for (final (toggle, label) in [
            (GameToggle.pixelPerfectEnabled, strings.gamePixelPerfect),
            (GameToggle.focusHitboxEnabled, strings.gameFocusHitbox),
            (GameToggle.faithBarEnabled, strings.gameFaithBar),
            (GameToggle.th02RapidFire, strings.gameRapidFire),
            (GameToggle.th03RapidFire, strings.gameRapidFire),
            (GameToggle.th03FocusEnabled, strings.gameFocusMode),
            (GameToggle.th03FocusPointEnabled, strings.gameFocusHitbox),
            (GameToggle.th075NativeResolution, strings.gameLowOverhead),
          ])
            if (has(toggle)) _switch(preferences, toggle, label),
          if (preferences.th05Display case final display?)
            ..._th05Display(preferences, display),
        ],
      ),
      (
        'input',
        strings.gameInputSettings,
        LucideIcons.keyboard,
        [_inputEntries(game)],
      ),
      (
        'touch',
        strings.gameTouchSettings,
        LucideIcons.hand,
        [
          for (final (toggle, label) in [
            (GameToggle.touchEnabled, strings.gameTouchEnabled),
            (GameToggle.alwaysHitbox, strings.gameAlwaysHitbox),
            (GameToggle.magnifierEnabled, strings.gameMagnifier),
          ])
            _switch(preferences, toggle, label),
          Builder(
            builder: (entry) => ListTile(
              title: Text(strings.gameTouchLayout),
              leading: const Icon(Icons.tune),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => TouchLayoutEditor.show(entry, (_) {
                final room = widget.room;
                Widget editor() => TouchLayoutEditor(
                  game: game,
                  store: widget.store.touch,
                  magnifierEnabled: preferences.enabled(
                    GameToggle.magnifierEnabled,
                  ),
                  restrictsMovement: room?.restrictsLocalMovement ?? false,
                  onMovementChanged: room == null
                      ? null
                      : () => unawaited(room.refreshMovement()),
                );
                return room == null
                    ? editor()
                    : ListenableBuilder(
                        listenable: room,
                        builder: (_, _) => editor(),
                      );
              }),
            ),
          ),
        ],
      ),
      (
        'volume',
        strings.gameVolumeSettings,
        LucideIcons.volume2,
        [
          _volume(preferences, 'bgmVolume', strings.gameMusicVolume),
          _volume(preferences, 'sfxVolume', strings.gameEffectsVolume),
          _volume(preferences, 'quickChatVolume', strings.roomQuickChatVolume),
        ],
      ),
      if (files != null)
        (
          'files',
          strings.gameStorageSettings,
          LucideIcons.folderOpen,
          [
            GameFilesPanel(
              key: ValueKey((files.replay.namespace, files.language)),
              workspace: files,
              play: _playReplay,
              padding: gameSettingsFieldPadding.add(
                const EdgeInsets.only(bottom: 8),
              ),
            ),
            if (!widget.multiplayer)
              ListTile(
                leading: const Icon(Icons.cloud_outlined),
                title: Text(strings.cloudSaves),
                trailing: const Icon(Icons.chevron_right),
                onTap: () =>
                    context.push('/account/cloud-saves?game=${game.id}'),
              ),
          ],
        ),
      (
        'advanced',
        strings.gameAdvancedSettings,
        LucideIcons.slidersHorizontal,
        [
          ListTile(
            title: Text(strings.gameVersion),
            trailing: Text(strings.gameOriginal),
          ),
          if (music.length > 1)
            _choice<String>(
              preferences,
              name: 'music',
              label: strings.gameMusic,
              options: {
                for (final mode in music)
                  mode: switch (mode) {
                    'ogg-stream' => strings.gameMusicStream,
                    'ogg-full' => strings.gameMusicFull,
                    'ogg-akyu' => strings.gameMusicAkyu,
                    'midi' => 'MIDI',
                    _ => strings.gameMusicNone,
                  },
              },
            ),
          if (preferences.values['music'] == 'midi' && music.contains('midi'))
            ExternalMidiSettings(
              midi: widget.store.midi,
              selectedId: preferences.values['externalMidiDeviceId'] as String,
              onChanged: _controller.saving
                  ? null
                  : (id) => _save(preferences, 'externalMidiDeviceId', id),
            ),
          for (final (toggle, label) in [
            (GameToggle.thpracEnabled, 'thprac'),
            (visibility, strings.gameLocalVisibility),
          ])
            if (has(toggle)) _switch(preferences, toggle, label),
        ],
      ),
    ];

    return ListView(
      key: PageStorageKey('settings.${game.id}.${widget.multiplayer}'),
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 16 : 24,
        vertical: 16,
      ),
      children: [
        Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: Card.outlined(
              key: const ValueKey('game settings groups'),
              margin: EdgeInsets.zero,
              elevation: 0,
              color: colors.surface,
              clipBehavior: Clip.antiAlias,
              child: ListTileTheme.merge(
                minLeadingWidth: 18,
                horizontalTitleGap: 12,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SwitchListTile(
                      key: const ValueKey(GamePreferences.scopeKey),
                      title: Text(
                        strings.gameUseGlobalSettings,
                        style: theme.textTheme.titleSmall,
                      ),
                      value: preferences.useGlobalSettings,
                      onChanged: _controller.saving
                          ? null
                          : (value) => _save(
                              preferences,
                              GamePreferences.scopeKey,
                              value,
                            ),
                    ),
                    const Divider(height: 1),
                    for (final (index, (key, name, icon, fields))
                        in entries.indexed) ...[
                      if (index > 0) const Divider(height: 1),
                      ExpansionTile(
                        key: PageStorageKey(key),
                        splashColor: Colors.transparent,
                        initiallyExpanded: compact && index == 0,
                        tilePadding: const EdgeInsetsDirectional.fromSTEB(
                          18,
                          0,
                          16,
                          0,
                        ),
                        leading: Icon(icon, size: 18),
                        title: Text(name, style: theme.textTheme.titleSmall),
                        expansionAnimationStyle:
                            MediaQuery.disableAnimationsOf(context)
                            ? AnimationStyle.noAnimation
                            : null,
                        shape: const Border(),
                        collapsedShape: const Border(),
                        children: [
                          ListTileTheme.merge(
                            dense: true,
                            titleTextStyle: theme.textTheme.bodySmall,
                            subtitleTextStyle: theme.textTheme.bodySmall
                                ?.copyWith(color: colors.onSurfaceVariant),
                            contentPadding: gameSettingsFieldPadding,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                for (final (i, field) in fields.indexed) ...[
                                  if (i > 0)
                                    const Divider(
                                      height: 1,
                                      indent: 48,
                                      endIndent: 16,
                                    ),
                                  field,
                                ],
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _inputEntries(Game game) => Padding(
    padding: gameSettingsFieldPadding,
    child: LayoutBuilder(
      builder: (fieldContext, constraints) {
        final strings = fieldContext.strings;
        final entries = [
          (
            GameInputDevice.keyboard,
            Icons.keyboard_outlined,
            strings.gameKeyboard,
          ),
          (
            GameInputDevice.gamepad,
            Icons.sports_esports_outlined,
            strings.gameGamepad,
          ),
        ];
        final style =
            ListTileTheme.of(fieldContext).titleTextStyle ??
            Theme.of(fieldContext).textTheme.bodySmall!;
        final halfWidth = (constraints.maxWidth - 16) / 2;
        const chromeWidth = 24.0 + 12 + 32 + 12;
        final inline =
            constraints.maxWidth > 480 &&
            entries.every(
              (item) =>
                  TextPainter.computeWidth(
                        text: TextSpan(text: item.$3, style: style),
                        textDirection: Directionality.of(fieldContext),
                        textScaler: MediaQuery.textScalerOf(fieldContext),
                        maxLines: 1,
                      ) +
                      chromeWidth <=
                  halfWidth,
            );
        Widget entry((GameInputDevice, IconData, String) item) {
          final (device, icon, label) = item;
          return ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(icon),
            title: Text(label),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => showDialog<void>(
              context: context,
              animationStyle: LauncherControl.overlayMotion(context),
              barrierDismissible: false,
              builder: (_) => GameInputDialog(
                game: game,
                store: widget.store,
                device: device,
                allowLocalDuel: game.id == 'th09' && !widget.multiplayer,
              ),
            ),
          );
        }

        if (inline) {
          return Row(
            spacing: 16,
            children: [
              for (final item in entries) Expanded(child: entry(item)),
            ],
          );
        }
        return Column(
          children: [
            for (final (index, item) in entries.indexed) ...[
              if (index > 0) const Divider(height: 1),
              entry(item),
            ],
          ],
        );
      },
    ),
  );

  Widget _switch(
    GamePreferences preferences,
    GameToggle toggle,
    String label, {
    bool inverted = false,
    String? description,
  }) => SwitchListTile(
    key: ValueKey(toggle),
    title: Text(label),
    subtitle: description == null ? null : Text(description),
    value: preferences.enabled(toggle) != inverted,
    onChanged: _controller.saving
        ? null
        : (value) => _save(preferences, toggle.name, value != inverted),
  );

  List<Widget> _th05Display(
    GamePreferences preferences,
    Map<String, Object> display,
  ) {
    final strings = context.strings;
    const key = GamePreferences.th05DisplayKey;
    void save(String field, Object value) =>
        _save(preferences, key, {...display, field: value});
    return [
      _choice<String>(
        preferences,
        name: 'bossBar',
        label: strings.th05BossBar,
        value: display['bossBar']! as String,
        options: {
          'native': strings.th05BarNative,
          'eosd': strings.th05BarEosd,
          'ring': strings.th05BarRing,
        },
        onChanged: (value) => save('bossBar', value),
      ),
      for (final (option, label) in [
        (Th05DisplayOption.phaseMarkers, strings.th05PhaseMarkers),
        (Th05DisplayOption.phaseStars, strings.th05PhaseStars),
        (Th05DisplayOption.phaseTimeout, strings.th05PhaseTimeout),
        (Th05DisplayOption.timeoutAsTime, strings.th05TimeoutAsTime),
        (Th05DisplayOption.numericDream, strings.th05NumericDream),
        (Th05DisplayOption.numericPower, strings.th05NumericPower),
      ])
        SwitchListTile(
          key: ValueKey(option),
          title: Text(label),
          value: display[option.name] == true,
          onChanged: _controller.saving || !option.canChange(display)
              ? null
              : (value) => save(option.name, value),
        ),
    ];
  }

  Widget _choice<T extends Object>(
    GamePreferences preferences, {
    required String name,
    required String label,
    required Map<T, String> options,
    String? description,
    T? value,
    ValueChanged<T>? onChanged,
  }) => LauncherSettingRow(
    label: label,
    description: description,
    controlWidth: (MediaQuery.sizeOf(context).width * .42)
        .clamp(112, 152)
        .toDouble(),
    control: LauncherSelect<T>(
      key: ValueKey(name),
      value: value ?? preferences.values[name] as T,
      label: label,
      labels: options,
      expand: true,
      onChanged: _controller.saving
          ? null
          : (value) {
              final save = onChanged ?? (T v) => _save(preferences, name, v);
              if (value != null) save(value);
            },
    ),
  );

  Widget _volume(GamePreferences preferences, String name, String label) =>
      GameVolumeField(
        key: ValueKey(name),
        label: label,
        value:
            preferences.values[name] as int? ??
            widget.launcherPreferences.quickChatVolume,
        canStart: () => !_controller.saving,
        save: (value) => _save(preferences, name, value, activeSlider: true),
      );

  String _languagePackSize(
    GameSettingsCatalog catalog,
    GamePreferences preferences,
  ) {
    final selected = catalog.languages.firstWhere(
      (pack) => pack.id == preferences.values['language'],
    );
    if (selected.bytes == 0) return context.strings.gameLanguageBuiltIn;
    return selected.bytes < 1024 * 1024
        ? '${(selected.bytes / 1024).toStringAsFixed(1)} KiB'
        : '${(selected.bytes / (1024 * 1024)).toStringAsFixed(2)} MiB';
  }
}
