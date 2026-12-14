import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/domain/room_common.dart';

enum LobbyConnection { loading, live, offline, unconfigured }

enum LobbyFailure { loadFailed, unavailable, disconnected, timeout }

enum LobbyRoomFilter {
  all,
  open,
  waiting,
  spectate;

  bool includes(LobbyRoom room) => switch (this) {
    all => true,
    open => room.canJoin,
    waiting => !room.playing,
    spectate => room.watchEntry,
  };
}

enum LobbyRule { limitMovement, challenge, noFocus, unrated }

typedef LobbySeat = ({
  String name,
  String? account,
  bool online,
  bool ready,
  RoomMovement? control,
  int wins,
  int? ratingGames,
});

class LobbyRoom {
  const LobbyRoom({
    required this.game,
    required this.code,
    required this.capacity,
    required this.difficulty,
    required this.playing,
    required this.joinable,
    required this.liveSpectator,
    required this.spectators,
    required this.seats,
    required this.rules,
    this.ballCount,
    this.createdAt,
    this.startedAt,
    this.track,
  });

  final Game game;
  final String code;
  final int capacity;
  final String? difficulty;
  final bool playing;
  final bool joinable;
  final bool liveSpectator;
  final int spectators;
  final List<LobbySeat?> seats;
  final List<LobbyRule> rules;
  final int? ballCount;
  final DateTime? createdAt;
  final DateTime? startedAt;
  final String? track;

  String get id => '${game.id}-$code';
  int get occupied => seats.whereType<LobbySeat>().length;
  bool get watchEntry => playing || occupied >= capacity;
  bool get canJoin => !watchEntry && joinable;

  static LobbyRoom? read(Object? value, Map<String, Game> games) {
    if (value is! Map<String, dynamic>) return null;
    final game = games[value['product']];
    final code = value['code'];
    final capacity = value['capacity'];
    if (game == null ||
        code is! String ||
        !validRoomCode(code) ||
        capacity is! int ||
        !(game.multiplayerRules?.playerCounts ?? const [2, 3]).contains(
          capacity,
        )) {
      return null;
    }
    final rawSeats = value['seats'] ?? value['initials'];
    final seats = rawSeats is List ? rawSeats : const [];
    final allowedNames = value['publicNames'] == true;
    final parsedSeats = List<LobbySeat?>.generate(capacity, (index) {
      final entry = index < seats.length ? seats[index] : null;
      if (entry == null) return null;
      final seat = entry is Map<String, dynamic> ? entry : null;
      final name = allowedNames ? cleanLabel(seat?['name'], 12) : '';
      final initial = cleanLabel(seat?['initial'] ?? entry, 1);
      final profile = seat?['profile'];
      final username = profile is Map<String, dynamic>
          ? profile['username']
          : null;
      final stats = seat?['stats'];
      final duelProfile = profile is Map ? profile['th09'] : null;
      return (
        name: name.isNotEmpty
            ? name
            : initial.isEmpty
            ? '?'
            : initial,
        account: username is String && _username.hasMatch(username)
            ? username
            : null,
        online: seat?['online'] != false,
        ready: seat?['ready'] == true,
        control: RoomMovement.parse(seat?['controlMode']),
        wins: stats is Map ? _bounded(stats['wins'], 999999) : 0,
        ratingGames: switch (duelProfile) {
          {'games': final int count} when count >= 0 => count,
          _ => null,
        },
      );
    }, growable: false);
    final spectators = _bounded(value['spectators'], 999);
    if (spectators == 0 && parsedSeats.every((seat) => seat == null)) {
      return null;
    }
    final difficulties =
        game.multiplayerRules?.difficulties ??
        const ['Easy', 'Normal', 'Hard', 'Lunatic', 'Extra'];
    final track = value['listeningTrack'];
    final title = track is Map ? cleanLabel(track['name'], 64) : '';
    final artist = track is Map ? cleanLabel(track['artist'], 64) : '';
    return LobbyRoom(
      game: game,
      code: code,
      capacity: capacity,
      difficulty:
          difficulties.isEmpty ||
              game.multiplayerRules?.selectInGame == true && game.id != 'th03'
          ? null
          : difficulties[_bounded(
              value['difficulty'],
              difficulties.length - 1,
            )],
      playing: value['phase'] != 'lobby',
      joinable: value['joinable'] == true,
      liveSpectator: value['spectatable'] == true,
      spectators: spectators,
      seats: List.unmodifiable(parsedSeats),
      rules: [
        if (value['disableCheatMovement'] == true) LobbyRule.limitMovement,
        if (value['challengeMode'] == true) LobbyRule.challenge,
        if (game.id == 'th02' && value['disableFocus'] == true)
          LobbyRule.noFocus,
        if (game.id == 'th09' && value['unrated'] == true) LobbyRule.unrated,
      ],
      ballCount: game.id == 'th01' ? _bounded(value['ballCount'], 9) : null,
      createdAt: _time(value['createdAt']),
      startedAt: _time(value['startedAt']),
      track: title.isEmpty
          ? null
          : (artist.isEmpty ? title : '$title | $artist'),
    );
  }
}

final _username = RegExp(r'^[A-Za-z0-9_.]{3,12}$');

/// Clamps a Relay counter to `0..max`; non-integers read as zero.
int boundedCount(Object? value, int max) => _bounded(value, max);

int _bounded(Object? value, int max) => value is int ? value.clamp(0, max) : 0;

DateTime? _time(Object? value) =>
    value is int && value > 0 && value < 4133980800000
    ? DateTime.fromMillisecondsSinceEpoch(value)
    : null;

enum LobbyReleaseResult { released, changed, unconfirmed }

typedef LobbyMembership = ({String product, String code, String? token});

final memberIdFormat = RegExp(r'^[A-Za-z0-9_-]{8,64}$');
final multiplayerProductFormat = RegExp(r'^th[0-9]{2,4}mp$');

/// Multiplayer titles and Relay endpoints published by the site manifest.
class LobbyManifest {
  const LobbyManifest({required this.gameIds, required this.relays});

  /// Catalog ids whose manifest entry declares a multiplayer runtime.
  final Set<String> gameIds;

  /// Candidate Relay addresses in priority order; the controller validates them.
  final List<Object?> relays;
}
