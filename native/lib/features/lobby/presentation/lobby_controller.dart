import 'dart:async';

import 'package:flutter/foundation.dart';

import 'package:touhouonline/shared/domain/game.dart';
import 'package:touhouonline/shared/domain/room_common.dart';
import 'package:touhouonline/features/lobby/domain/lobby_models.dart';
import 'package:touhouonline/features/lobby/domain/lobby_repository.dart';
import 'package:touhouonline/features/lobby/presentation/lobby_state.dart';

/// Owns the directory lifecycle: manifest, Relay failover, refresh pacing,
/// product filtering and membership release. Sockets stay behind
/// [LobbyRepository].
class LobbyController extends ChangeNotifier {
  LobbyController(
    Iterable<Game> games, {
    required this.origin,
    required this.repository,
  }) : _catalog = {
         for (final game in games)
           if (game.multiplayer) game.multiplayerProduct: game,
       };

  final Uri origin;
  final LobbyRepository repository;
  final Map<String, Game> _catalog;
  String? _member;
  static const _readLimit = Duration(seconds: 12);
  // The Relay accepts one directory refresh per 150 ms on a socket.
  static const _refreshDelay = Duration(milliseconds: 180);
  static const _pageLimit = 200;
  LobbyChannel? _channel;
  StreamSubscription<dynamic>? _messages;
  Timer? _deadline;
  Timer? _retry;
  Timer? _scheduledRefresh;
  bool _started = false;
  bool _disposed = false;
  int _epoch = 0;
  int _failures = 0;
  int _relayIndex = 0;
  List<Uri> _relays = const [];
  late Map<String, Game> _games = _catalog;
  LobbyViewState _state = const LobbyLoading();
  bool _allGamesCapped = false;
  String? _filteredGame;
  String _loadedProduct = '';
  String? _pendingProduct;
  LobbyMembership? _releasingMembership;
  Completer<LobbyReleaseResult>? _releaseReply;
  Timer? _releaseDeadline;

  late final availableGameIds = ValueNotifier<Set<String>>(
    Set.unmodifiable(_catalog.values.map((game) => game.id)),
  );

  LobbyViewState get state => _state;
  LobbyListing get _listing => _state.listing;
  set _listing(LobbyListing value) => _state = _state.withListing(value);

  LobbyConnection get connection => _state.connection;
  List<LobbyRoom> get rooms => _listing.rooms;
  bool get refreshing => switch (_state) {
    LobbyLive(:final refreshing) => refreshing,
    _ => false,
  };
  bool get globalRoomCodes => _listing.globalRoomCodes;
  int get total => _listing.total;
  String get publishedProduct => _listing.publishedProduct;
  String? get occupiedRoomCode => _listing.membership?.code;
  bool get canReleaseMembership =>
      connection == LobbyConnection.live &&
      supportsMembershipRelease &&
      !releasingMembership;
  bool get supportsMembershipRelease =>
      _listing.supportsMembershipRelease && _listing.membership?.token != null;
  bool get releasingMembership => _releaseReply != null;
  LobbyFailure? get failure => switch (_state) {
    LobbyOffline(:final failure) => failure,
    _ => null,
  };

  /// The Relay the directory currently targets, if any is published.
  Uri? get relayEndpoint =>
      _relays.isEmpty ? null : _relays[_relayIndex % _relays.length];

  RoomRelay? get roomRelay =>
      connection == LobbyConnection.live && _relays.isNotEmpty
      ? (
          endpoint: _relays[_relayIndex % _relays.length],
          origin: origin,
          member: _member!,
          products: _games,
        )
      : null;

  void start() {
    if (_started || _disposed) return;
    _started = true;
    unawaited(_initialize());
  }

  Future<LobbyReleaseResult> releaseMembership() async {
    final channel = _channel;
    final membership = _listing.membership;
    if (!canReleaseMembership || channel == null || membership == null) {
      return LobbyReleaseResult.unconfirmed;
    }
    final reply = _releaseReply = Completer<LobbyReleaseResult>();
    _releasingMembership = membership;
    _releaseDeadline = Timer(const Duration(seconds: 8), () {
      _finishRelease(LobbyReleaseResult.unconfirmed);
      notifyListeners();
    });
    try {
      channel.requestRelease(membership.token!);
    } on Object {
      _finishRelease(LobbyReleaseResult.unconfirmed);
    }
    notifyListeners();
    return reply.future;
  }

  void _finishRelease(LobbyReleaseResult result) {
    _releaseDeadline?.cancel();
    _releaseDeadline = null;
    _releasingMembership = null;
    final reply = _releaseReply;
    _releaseReply = null;
    reply?.complete(result);
  }

  bool _receiveMembership(Map<String, dynamic> directory) {
    final previous = (_listing.membership, _listing.supportsMembershipRelease);
    final active = directory['mine'];
    final membership = switch (active) {
      {'product': final String product, 'code': final String code}
          when multiplayerProductFormat.hasMatch(product) &&
              validRoomCode(code) =>
        (
          product: product,
          code: code,
          token: switch (active['recoveryToken']) {
            final String token when memberIdFormat.hasMatch(token) => token,
            _ => null,
          },
        ),
      _ => null,
    };
    final supported = directory['membershipRecovery'] == true;
    _listing = _listing.copyWith(
      membership: () => membership,
      supportsMembershipRelease: supported,
    );
    final requested = _releasingMembership;
    if (requested != null && membership != requested) {
      _finishRelease(
        membership == null
            ? LobbyReleaseResult.released
            : LobbyReleaseResult.changed,
      );
    }
    return previous != (membership, supported);
  }

  String get _requestedProduct => _allGamesCapped
      ? _games.entries
                .where((entry) => entry.value.id == _filteredGame)
                .firstOrNull
                ?.key ??
            ''
      : '';

  void filterGame(String? gameId) {
    if (_disposed || _filteredGame == gameId) return;
    _filteredGame = gameId;
    if (connection == LobbyConnection.live &&
        !refreshing &&
        _requestedProduct != _loadedProduct) {
      _queueRefresh();
      notifyListeners();
    }
  }

  void refresh() {
    if (_disposed || refreshing) return;
    if (connection != LobbyConnection.live || _channel == null) {
      if (connection != LobbyConnection.loading) unawaited(_initialize());
      return;
    }
    _queueRefresh();
    notifyListeners();
  }

  void _setRefreshing(bool value) {
    if (_state case final LobbyLive live when live.refreshing != value) {
      _state = LobbyLive(live.listing, refreshing: value);
    }
  }

  void _queueRefresh() {
    _setRefreshing(true);
    final epoch = _epoch;
    _scheduledRefresh = Timer(_refreshDelay, () {
      _scheduledRefresh = null;
      final channel = _channel;
      if (!_current(epoch) || channel == null) return;
      final product = _pendingProduct = _requestedProduct;
      _awaitDirectory(epoch);
      try {
        channel.requestRefresh(product);
      } on Object {
        _interrupted(epoch, LobbyFailure.loadFailed);
      }
    });
  }

  Future<void> _initialize() async {
    _disconnect();
    final epoch = ++_epoch;
    _state = LobbyLoading(_listing);
    notifyListeners();
    try {
      final manifest = await repository.readManifest();
      if (!_current(epoch)) return;
      _games = Map.unmodifiable({
        for (final entry in _catalog.entries)
          if (manifest.gameIds.contains(entry.value.id)) entry.key: entry.value,
      });
      final available = _games.values.map((game) => game.id).toSet();
      if (!setEquals(availableGameIds.value, available)) {
        availableGameIds.value = Set.unmodifiable(available);
      }
      _relays = {
        for (final value in manifest.relays)
          if (_relay(value) case final Uri relay) relay,
      }.toList();
      _relayIndex = 0;
      if (_relays.isEmpty || _games.isEmpty) {
        _state = LobbyUnconfigured(
          LobbyListing(globalRoomCodes: _listing.globalRoomCodes),
        );
        notifyListeners();
      } else {
        await _connect(epoch);
      }
    } on Object {
      _interrupted(epoch, LobbyFailure.loadFailed);
    }
  }

  Uri? _relay(Object? raw) {
    final address = raw is String ? Uri.tryParse(raw) : null;
    if (address == null ||
        address.host.isEmpty ||
        address.userInfo.isNotEmpty) {
      return null;
    }
    if (address.scheme == 'wss' ||
        address.scheme == 'ws' &&
            _loopback(address.host) &&
            _loopback(origin.host)) {
      return address;
    }
    return null;
  }

  bool _loopback(String host) =>
      const ['localhost', '127.0.0.1', '::1'].contains(host);

  bool _current(int epoch) => !_disposed && epoch == _epoch;

  Future<void> _connect(int epoch) async {
    if (!_current(epoch)) return;
    final member = _member ??= await repository.member();
    if (!_current(epoch)) return;
    _allGamesCapped = false;
    _loadedProduct = '';
    final relay = _relays[_relayIndex % _relays.length];
    try {
      final channel = await repository.connect(relay, member: member);
      if (!_current(epoch)) {
        await channel.close();
        return;
      }
      _channel = channel;
      _awaitDirectory(epoch);
      _messages = channel.frames.listen(
        (frame) => _receive(epoch, frame),
        onError: (Object _) => _interrupted(epoch, LobbyFailure.disconnected),
        onDone: () => _interrupted(epoch, LobbyFailure.disconnected),
        cancelOnError: true,
      );
    } on TimeoutException {
      _interrupted(epoch, LobbyFailure.timeout);
    } on Object {
      _interrupted(epoch, LobbyFailure.unavailable);
    }
  }

  void _awaitDirectory(int epoch) {
    _deadline?.cancel();
    _deadline = Timer(
      _readLimit,
      () => _interrupted(epoch, LobbyFailure.timeout),
    );
  }

  void _receive(int epoch, Map<String, dynamic> decoded) {
    if (!_current(epoch)) return;
    if (decoded['type'] != 'directory' ||
        decoded['version'] != 1 ||
        decoded['rooms'] is! List) {
      return;
    }
    final pending = _pendingProduct;
    final product = decoded['product'] is String
        ? decoded['product'] as String
        : pending ?? _loadedProduct;
    final membershipChanged = _receiveMembership(decoded);
    if (pending != null ? product != pending : product != _loadedProduct) {
      if (membershipChanged) notifyListeners();
      return;
    }
    if (pending != null) _pendingProduct = null;
    final rows = decoded['rooms'] as List;
    final reportedTotal = boundedCount(decoded['total'], 100000);
    final capped = reportedTotal > rows.length || rows.length > _pageLimit;
    if (product.isEmpty) _allGamesCapped = capped;
    _loadedProduct = product;
    // Keep the last applicable rows while a new filter is in flight. A
    // late result for the previous filter never replaces the current list.
    if (product == _requestedProduct ||
        (product.isEmpty && publishedProduct != _requestedProduct)) {
      _publishRooms(rows, product, capped ? reportedTotal : 0);
    }
    _listing = _listing.copyWith(
      globalRoomCodes: decoded['globalRoomCodes'] == true,
    );
    _state = LobbyLive(_listing, refreshing: _scheduledRefresh != null);
    _deadline?.cancel();
    _failures = 0;
    if (!refreshing && product != _requestedProduct) _queueRefresh();
    notifyListeners();
  }

  void _publishRooms(List<dynamic> rows, String product, int reportedTotal) {
    final entries = <String, LobbyRoom>{};
    for (final row in rows.take(_pageLimit)) {
      if (LobbyRoom.read(row, _games) case final LobbyRoom room
          when product.isEmpty || room.game.multiplayerProduct == product) {
        entries[room.id] = room;
      }
    }
    final published = List<LobbyRoom>.unmodifiable(entries.values);
    _listing = _listing.copyWith(
      rooms: published,
      publishedProduct: product,
      total: reportedTotal > published.length
          ? reportedTotal
          : published.length,
    );
  }

  void _interrupted(int epoch, LobbyFailure problem) {
    if (!_current(epoch)) return;
    _state = LobbyOffline(_listing, failure: problem);
    final current = ++_epoch;
    _disconnect();
    notifyListeners();
    _retry = Timer(Duration(seconds: (2 << _failures.clamp(0, 3))), () {
      if (!_current(current)) return;
      if (_relays.isEmpty) {
        unawaited(_initialize());
      } else {
        _relayIndex++;
        ++_epoch;
        unawaited(_connect(_epoch));
      }
    });
    _failures++;
  }

  void _disconnect() {
    _deadline?.cancel();
    _retry?.cancel();
    _finishRelease(LobbyReleaseResult.unconfirmed);
    _scheduledRefresh?.cancel();
    _scheduledRefresh = null;
    _pendingProduct = null;
    _setRefreshing(false);
    _messages?.cancel().ignore();
    _messages = null;
    _channel?.close().ignore();
    _channel = null;
  }

  @override
  void dispose() {
    _disposed = true;
    _disconnect();
    if (_started) repository.close();
    availableGameIds.dispose();
    super.dispose();
  }
}
