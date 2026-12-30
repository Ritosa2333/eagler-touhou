import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';

enum BookCategory {
  all(Icons.grid_view_outlined),
  favorites(Icons.star_outline),
  windows(Icons.desktop_windows_outlined),
  versus(Icons.sports_martial_arts_outlined),
  fighting(Icons.sports_esports_outlined),
  spinOff(Icons.extension_outlined),
  pc98(Icons.album_outlined),
  doujin(Icons.category_outlined);

  const BookCategory(this.icon);
  final IconData icon;

  static const multiplayerGroups = [all, versus, windows, fighting, pc98];

  String label(LauncherStrings strings) => switch (this) {
    all => strings.allGames,
    favorites => strings.favorites,
    windows => strings.mainlineGames,
    versus => strings.versusGames,
    fighting => strings.fightingGames,
    spinOff => strings.spinOffs,
    pc98 => strings.classicGames,
    doujin => strings.fanGames,
  };
}

/// Older packages report their room generation but no transport capability.
typedef NativeRoomBuild = ({String generation, bool? webRtc});

typedef GameData = ({String name, int bytes, String sha256});
typedef PreparedGameData = ({GameData file, String layout});
typedef Pc98GameData = ({
  List<String> disks,
  GameData? base,
  String? manifestSha256,
});

GameData _gameData(Map<String, dynamic> row) => (
  name: row['name'] as String,
  bytes: row['bytes'] as int,
  sha256: row['sha256'] as String,
);

typedef GameLanguage = ({String id, String title, int bytes});

class ReplayCatalog {
  const ReplayCatalog({
    required this.namespace,
    required this.prefix,
    this.directory = 'replay',
    this.slotPrefix,
    this.slots = 0,
    this.filename = false,
    this.sharedExtensionSlot = false,
    this.legacyPrefix,
    this.extensions = const ['rpy', 'rpyx'],
  });

  factory ReplayCatalog.fromJson(Map<String, dynamic> row) => ReplayCatalog(
    namespace: row['namespace'] as String,
    prefix: row['prefix'] as String,
    directory: row['directory'] as String? ?? 'replay',
    slotPrefix: row['slotPrefix'] as String?,
    slots: row['slots'] as int,
    filename: row['filename'] as bool,
    sharedExtensionSlot: row['sharedExtensionSlot'] as bool,
    legacyPrefix: row['legacyPrefix'] as String?,
    extensions: List<String>.from(row['extensions'] as List),
  );

  final String namespace;
  final String prefix;
  final String directory;
  final String? slotPrefix;
  final int slots;
  final bool filename;
  final bool sharedExtensionSlot;
  final String? legacyPrefix;
  final List<String> extensions;
}

class GameFilesCatalog {
  const GameFilesCatalog({
    required this.score,
    required this.normal,
    this.multiplayer,
    this.hints = const [],
    this.saveArchive = false,
    this.languageScoped = false,
  });

  factory GameFilesCatalog.fromJson(Map<String, dynamic> row) =>
      GameFilesCatalog(
        score: row['score'] as String,
        normal: ReplayCatalog.fromJson(row['normal'] as Map<String, dynamic>),
        multiplayer: row['multiplayer'] == null
            ? null
            : ReplayCatalog.fromJson(
                row['multiplayer'] as Map<String, dynamic>,
              ),
        hints: List<String>.from(row['hints'] as List),
        saveArchive: row['saveArchive'] as bool,
        languageScoped: row['languageScoped'] as bool,
      );

  final String score;
  final ReplayCatalog normal;
  final ReplayCatalog? multiplayer;
  final List<String> hints;
  final bool saveArchive;
  final bool languageScoped;
}

class NativeLaunchProfile {
  const NativeLaunchProfile({
    required this.product,
    required this.target,
    required this.flags,
    this.supportsReplay = true,
    this.replayTiming,
  });

  factory NativeLaunchProfile.fromJson(Map<String, dynamic> data) =>
      NativeLaunchProfile(
        product: data['product'] as String,
        target: data['target'] as String,
        flags: Set<String>.from(data['flags'] as List),
        supportsReplay: data['supportsReplay'] as bool? ?? true,
        replayTiming: data['replayTiming'] as String?,
      );

  final String product;
  final String target;
  final Set<String> flags;
  final bool supportsReplay;
  final String? replayTiming;
}

class GameSettingsCatalog {
  static bool get _desktop =>
      defaultTargetPlatform == TargetPlatform.windows ||
      defaultTargetPlatform == TargetPlatform.linux;

  const GameSettingsCatalog({
    this.highRefresh = false,
    this.features = const [],
    this.nativeLaunch = const {},
    this.languages = const [],
    this.renderScales = const [],
    this.music = const ['none'],
  });

  factory GameSettingsCatalog.fromJson(Map<String, dynamic> data) =>
      GameSettingsCatalog(
        highRefresh: data['highRefresh'] as bool,
        features: List<String>.from(data['features'] as List),
        nativeLaunch: {
          for (final profiles in [
            data['nativeLaunch'],
            if (_desktop) data['desktopLaunch'],
          ])
            for (final entry in (profiles as Map? ?? {}).entries)
              entry.key as String: NativeLaunchProfile.fromJson(
                entry.value as Map<String, dynamic>,
              ),
        },
        languages: [
          for (final row in data['languages'] as List)
            (
              id: row['id'] as String,
              title: row['title'] as String,
              bytes: row['bytes'] as int,
            ),
        ],
        renderScales: List<int>.from(data['renderScales'] as List),
        music: List<String>.from(data['music'] as List),
      );

  final bool highRefresh;
  final List<String> features;
  final Map<String, NativeLaunchProfile> nativeLaunch;
  NativeLaunchProfile? runtime(bool multiplayer, {bool replay = false}) {
    final profile = nativeLaunch[multiplayer ? 'multiplayer' : 'single'];
    return replay && profile?.supportsReplay == false ? null : profile;
  }

  final List<GameLanguage> languages;
  final List<int> renderScales;
  final List<String> music;
}

typedef RoomTimingPolicy = ({
  bool rollback,
  bool measuredStartup,
  bool runtimeTiming,
  int manualDelayLimit,
});

typedef RoomLoadoutField = ({
  Map<String, String> title,
  List<int> values,
  Map<String, List<String>> labels,
});

class MultiplayerRules {
  const MultiplayerRules({
    required this.product,
    required this.playerCounts,
    required this.difficulties,
    this.selectInGame = false,
    this.loadoutFields = const [],
    this.challengeMode = false,
    this.timing,
  });

  factory MultiplayerRules.fromJson(Map<String, dynamic> row) {
    final timing = row['timing'];
    return MultiplayerRules(
      product: row['product'] as String,
      selectInGame: row['selectInGame'] == true,
      loadoutFields: [
        for (final field in row['loadoutFields'] as List? ?? const [])
          (
            title: Map<String, String>.from(field['title'] as Map),
            values: List<int>.from(field['values'] as List),
            labels: {
              for (final entry in (field['labels'] as Map).entries)
                entry.key as String: List<String>.from(entry.value as List),
            },
          ),
      ],
      challengeMode: row['challengeMode'] == true,
      timing:
          timing is Map<String, dynamic> && timing['manualDelayLimit'] is int
          ? (
              rollback: timing['rollback'] == true,
              measuredStartup: timing['measuredStartup'] == true,
              runtimeTiming: timing['runtimeTiming'] == true,
              manualDelayLimit: timing['manualDelayLimit'] as int,
            )
          : null,
      playerCounts: List.unmodifiable(
        (row['playerCounts'] as List).cast<int>(),
      ),
      difficulties: List.unmodifiable(
        (row['difficulties'] as List).cast<String>(),
      ),
    );
  }

  final String product;
  final List<int> playerCounts;
  final List<String> difficulties;
  final bool selectInGame;
  final bool challengeMode;
  final RoomTimingPolicy? timing;
  final List<RoomLoadoutField> loadoutFields;

  bool acceptsLoadout(int index) =>
      index >= 0 &&
      loadoutFields.isNotEmpty &&
      index < loadoutFields.first.values.length;

  // Relay stores one flat index. Keep every other dimension fixed when
  // switching a character, shot, support or spirit.
  Iterable<({String title, Map<int, String> labels})> loadoutChoices(
    int selected,
    String language,
  ) sync* {
    if (!acceptsLoadout(selected)) return;
    for (final field in loadoutFields) {
      final labels = field.labels[language]!;
      yield (
        title: field.title[language]!,
        labels: {
          for (final (index, label) in labels.indexed)
            if (loadoutFields.every(
              (other) =>
                  other == field ||
                  other.values[index] == other.values[selected],
            ))
              index: label,
        },
      );
    }
  }
}

class Game {
  const Game({
    required this.id,
    required this.number,
    required this.title,
    required this.subtitle,
    required this.category,
    required this.nameOrder,
    required this.multiplayer,
    this.artwork,
    this.shortTitle = '',
    this.multiplayerRules,
    this.data,
    this.preparedData,
    this.pc98,
    this.dataAliases = const [],
    this.packageMaxBytes = 256 * 1024 * 1024,
    this.files,
    this.settings = const GameSettingsCatalog(),
  });

  factory Game.fromJson(Map<String, dynamic> row) => Game(
    id: row['id'] as String,
    number: row['number'] as String,
    title: row['title'] as String,
    subtitle: row['subtitle'] as String,
    category: row['category'] == 'spin-off'
        ? BookCategory.spinOff
        : BookCategory.values.byName(row['category'] as String),
    nameOrder: row['nameOrder'] as int,
    multiplayer: row['multiplayer'] as bool,
    shortTitle: row['shortTitle'] as String? ?? '',
    multiplayerRules: row['multiplayerRules'] is Map<String, dynamic>
        ? MultiplayerRules.fromJson(
            row['multiplayerRules'] as Map<String, dynamic>,
          )
        : null,
    artwork: row['artwork'] as String?,
    data: _gameData((row['data'] as Map).cast<String, dynamic>()),
    pc98: switch (row['data']['pc98']) {
      final Map disks => (
        disks: List<String>.from(disks['disks'] as List),
        base: disks['base'] == null
            ? null
            : _gameData(disks['base'] as Map<String, dynamic>),
        manifestSha256: disks['manifestSha256'] as String?,
      ),
      _ => null,
    },
    preparedData: switch (row['data']['prepared']) {
      final Map prepared => (
        file: _gameData(prepared.cast<String, dynamic>()),
        layout: prepared['layout'] as String,
      ),
      _ => null,
    },
    dataAliases: (row['data']['aliases'] as List?)?.cast<String>() ?? const [],
    packageMaxBytes: row['packageMaxBytes'] as int? ?? 256 * 1024 * 1024,
    files: GameFilesCatalog.fromJson(row['files'] as Map<String, dynamic>),
    settings: GameSettingsCatalog.fromJson(
      row['settings'] as Map<String, dynamic>,
    ),
  );

  final String id;
  final String number;
  final String title;
  final String subtitle;
  final BookCategory category;
  final int nameOrder;
  final bool multiplayer;
  final String shortTitle;
  final MultiplayerRules? multiplayerRules;
  final String? artwork;

  String get multiplayerProduct => multiplayerRules?.product ?? '${id}mp';
  final GameData? data;
  final PreparedGameData? preparedData;
  final Pc98GameData? pc98;
  final List<String> dataAliases;
  final int packageMaxBytes;
  final GameFilesCatalog? files;
  final GameSettingsCatalog settings;

  String get displayCode => double.tryParse(number) == null ? id : 'th$number';

  bool matches(String query) => '$id th$number $title $subtitle'
      .toLowerCase()
      .contains(query.trim().toLowerCase());

  static Future<List<Game>> load() async {
    final catalog = await rootBundle.loadString('assets/game_catalog.json');
    return (jsonDecode(catalog) as List<dynamic>)
        .map((row) => Game.fromJson(row as Map<String, dynamic>))
        .toList(growable: false);
  }
}
