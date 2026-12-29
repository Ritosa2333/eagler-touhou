import 'dart:convert';
import 'dart:math';

import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/domain/room_common.dart';

typedef RoomOptions = ({
  int players,
  int difficulty,
  bool private,
  bool limitMovement,
  bool unrated,
});

typedef RoomTiming = ({bool rollback, int? frames});
typedef RoomInput = ({String movementMode, bool touchEnabled});
typedef RoomInputLoader = Future<RoomInput?> Function(
  Game game, {
  required bool restrictMovement,
});

enum RoomRule {
  challengeMode,
  challengeKeepBullets,
  disableLocalChargePriority,
  showHitboxes,
  disableFocus,
  ballCount,
  initialSpares,
  initialBombs,
  chapterThreshold;

  List<int>? choices(Game game) => switch (this) {
    ballCount => const [1, 2, 3, 4, 6, 8, 9],
    initialSpares => const [0, 1, 2, 3, 4, 5],
    initialBombs => game.id == 'th05' ? const [0, 1, 2, 3] : const [0, 1, 2],
    chapterThreshold => List.generate(19, (index) => 500000 + index * 250000),
    _ => null,
  };

  Object? parse(Object? value, Game game) {
    if (this == challengeMode && game.multiplayerRules?.challengeMode != true) {
      return null;
    }
    final allowed = choices(game);
    if (allowed == null) return value is bool ? value : null;
    return value is int && allowed.contains(value) ? value : null;
  }
}

class RoomRequest {
  const RoomRequest({
    required this.game,
    required this.code,
    this.create,
    this.watch = false,
    this.autoSeat = false,
  });

  final Game game;
  final String code;
  final RoomOptions? create;
  final bool watch;
  final bool autoSeat;

  String get location => Uri(
    pathSegments: ['', 'lobby', 'room', game.id, code],
    queryParameters: watch
        ? {'watch': '1'}
        : autoSeat
        ? {'join': '1'}
        : null,
  ).toString();

  Uri inviteLink(Uri origin, String language) {
    final payload = jsonEncode({
      'g': game.multiplayerProduct,
      'r': code,
      'f': true,
      'a': 'join',
      if (watch) 's': true,
    });
    final token = base64Url.encode(utf8.encode(payload)).replaceAll('=', '');
    return origin
        .resolve('/')
        .replace(queryParameters: {'j': token, 'lang': language});
  }

  static RoomRequest? fromInviteLink(
    String input,
    Uri lobbyOrigin,
    Iterable<Game> games,
  ) {
    if (input.length > 2048) return null;
    try {
      final address = Uri.tryParse(input);
      if (address == null ||
          !address.hasAuthority ||
          address.scheme != lobbyOrigin.scheme ||
          address.userInfo.isNotEmpty ||
          address.origin != lobbyOrigin.origin ||
          (address.path.isNotEmpty && address.path != '/')) {
        return null;
      }
      return fromInviteQuery(address.queryParametersAll, games);
    } on FormatException {
      return null;
    }
  }

  static RoomRequest? fromInviteQuery(
    Map<String, List<String>> query,
    Iterable<Game> games,
  ) {
    String? single(String key) {
      final values = query[key];
      return values?.length == 1 ? values!.single : null;
    }

    final Object? data;
    if (query.containsKey('j')) {
      final token = single('j');
      if (token == null ||
          token.length > 2048 ||
          !RegExp(r'^[a-zA-Z0-9_-]+$').hasMatch(token)) {
        return null;
      }
      try {
        data = jsonDecode(
          utf8.decode(base64Url.decode(base64Url.normalize(token))),
        );
      } on FormatException {
        return null;
      }
    } else {
      if ((query['lobbyAction']?.length ?? 0) > 1 ||
          (query['fromLobby']?.length ?? 0) > 1) {
        return null;
      }
      data = {
        'g': single('game'),
        'r': single('mpRoom'),
        'a': single('lobbyAction'),
        'f': single('fromLobby') == '1',
      };
    }

    if (data case {'g': final String product, 'r': final String code}
        when validRoomCode(code)) {
      final intent = data['a'];
      if (intent != null && intent != 'join') return null;
      final game = games
          .where(
            (game) => game.multiplayer && game.multiplayerProduct == product,
          )
          .firstOrNull;
      if (game != null) {
        final watch = intent == 'join' && data['s'] == true;
        return RoomRequest(
          game: game,
          code: code,
          watch: watch,
          autoSeat: !watch && intent == 'join' && data['f'] == true,
        );
      }
    }
    return null;
  }

  static String newCode(Iterable<String> reserved) {
    final random = Random.secure();
    final unavailable = reserved.toSet();
    var code = '';
    do {
      code = (1000 + random.nextInt(9000)).toString();
    } while (unavailable.contains(code));
    return code;
  }
}

enum RoomConnection { connecting, connected, reconnecting, closed }

enum RoomProblem {
  timeout,
  disconnected,
  unavailableGame,
  movementRequired,
  webRtcRequired,
  rejected,
  expired,
  unavailable,
  replaced,
  conflictingMembership,
  removed,
  roomLimit,
  connectionLimit;

  static RoomProblem? terminal(int? code, String? reason) => switch (code) {
    1008 || 4007 => unavailable,
    4004 => expired,
    4008 => switch (reason) {
      'room creation limit' => roomLimit,
      'connection limit' => connectionLimit,
      _ => replaced,
    },
    4009 => conflictingMembership,
    4010 => removed,
    _ => null,
  };
}

typedef RoomParticipant = ({
  String id,
  String name,
  String? account,
  bool offline,
  bool ready,
  bool nativeRuntime,
  int loadout,
  RoomMovement? movement,
  int? ratingGames,
});

class RoomSnapshot {
  const RoomSnapshot({
    required this.options,
    required this.seats,
    required this.spectators,
    required this.phase,
    this.rules = const {},
    this.timing,
    this.serial = 0,
    this.settingsVersion,
    this.title,
    this.startTiming = const {},
    this.startupRoutes = const [],
    this.seatRoutes = const {},
  });

  final RoomOptions options;
  final List<RoomParticipant?> seats;
  final List<RoomParticipant> spectators;
  final String phase;
  final Map<RoomRule, Object> rules;
  final RoomTiming? timing;
  final int serial;
  final int? settingsVersion;
  final String? title;
  final Map<String, Object> startTiming;
  final List<String> startupRoutes;
  final Map<int, String> seatRoutes;
  bool get waiting => phase == 'lobby';

  static RoomSnapshot? parse(Object? json, Game game) {
    if (json is! Map<String, dynamic>) return null;
    final count = json['playerCount'];
    final seats = json['seats'];
    final phase = json['phase'];
    final settingsVersion = json['settingsVersion'];
    if (settingsVersion != null && (settingsVersion is! int || settingsVersion < 1)) {
      return null;
    }
    if (count is! int ||
        !(game.multiplayerRules?.playerCounts ?? const [2, 3]).contains(
          count,
        ) ||
        seats is! List ||
        !const ['lobby', 'starting', 'running'].contains(phase)) {
      return null;
    }
    final advertised = json['startupRoutes'];
    final routes = advertised is List
        ? advertised.whereType<String>().where(const {'auto', 'direct', 'turn', 'swarm'}.contains).toSet()
        : const <String>{};
    final observers = json['spectators'];
    final timingPolicy = game.multiplayerRules?.timing;
    final measured = timingPolicy?.measuredStartup == true;
    final title = cleanLabel(json['roomName'], 32);
    return RoomSnapshot(
      options: (
        players: count,
        difficulty: (json['difficulty'] is int ? json['difficulty'] as int : 1)
            .clamp(0, (game.multiplayerRules?.difficulties.length ?? 5) - 1),
        private: json['visibility'] == 'private',
        limitMovement: json['disableCheatMovement'] == true,
        unrated: json['unrated'] == true,
      ),
      seats: List.unmodifiable(
        List<RoomParticipant?>.generate(
          count,
          (i) => i < seats.length ? _participant(seats[i]) : null,
        ),
      ),
      spectators: List.unmodifiable(
        observers is List
            ? observers.take(64).map(_participant).whereType<RoomParticipant>()
            : const <RoomParticipant>[],
      ),
      phase: phase as String,
      startupRoutes: List.unmodifiable(routes),
      seatRoutes: Map.unmodifiable({
        for (var i = 0; i < count && i < seats.length; i++)
          if (seats[i] case {'startupRoute': final String route} when routes.contains(route))
            i: route,
      }),
      timing: _parseTiming(json, timingPolicy),
      rules: Map.unmodifiable({
        for (final rule in RoomRule.values)
          if (rule.parse(json[rule.name], game) case final Object value)
            rule: value,
      }),
      serial: json['startSerial'] is int ? json['startSerial'] as int : 0,
      settingsVersion: settingsVersion as int?,
      startTiming: {
        for (final key in const ['adonisMode', 'inputDelay'])
          if (json[key] case final int value) key: value,
        // The Relay publishes defaults for every room but only accepts
        // these fields at start when the product measures startup latency.
        if (measured) ...{
          if (json['predictionReserve'] case final int value)
            'predictionReserve': value,
          if (json['inputDelayAuto'] case final bool value)
            'inputDelayAuto': value,
        },
      },
      title: title.isEmpty ? null : title,
    );
  }

  static RoomTiming? _parseTiming(
    Map<String, dynamic> json,
    RoomTimingPolicy? policy,
  ) {
    final mode = json['adonisMode'];
    final choice = json['timingChoice'];
    if (policy == null || !const [0, 1, 2].contains(mode)) return null;
    if (choice != 'auto' &&
        (choice is! int || choice < 0 || choice > policy.manualDelayLimit)) {
      return null;
    }
    return (
      rollback: policy.rollback && mode != 1,
      frames: choice == 'auto' ? null : choice as int,
    );
  }
}

final _participantId = RegExp(r'^[A-Za-z0-9_-]{8,64}$');
final _accountId = RegExp(r'^[A-Za-z0-9_.]{3,12}$');
RoomParticipant? _participant(Object? value) {
  if (value is! Map<String, dynamic> ||
      value['clientId'] is! String ||
      !_participantId.hasMatch(value['clientId'] as String)) {
    return null;
  }
  final nickname = cleanLabel(value['name'], 12);
  final profile = value['profile'];
  final username = profile is Map ? profile['username'] : null;
  final stats = profile is Map ? profile['th09'] : null;
  return (
    id: value['clientId'] as String,
    name: nickname,
    account: username is String && _accountId.hasMatch(username)
        ? username
        : null,
    offline: value['offline'] == true,
    ready: value['ready'] == true,
    nativeRuntime: value['nativeRuntime'] == true,
    loadout: value['loadout'] is int ? value['loadout'] as int : 0,
    movement: RoomMovement.parse(value['controlMode']),
    ratingGames: switch (stats) {
      {'games': final int games} when games >= 0 => games,
      _ => null,
    },
  );
}
