import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:uuid/uuid.dart';

import 'package:touhouonline/core/storage/key_value_store.dart';
import 'package:touhouonline/features/lobby/data/site_manifest.dart';
import 'package:touhouonline/features/lobby/domain/lobby_models.dart';
import 'package:touhouonline/features/lobby/domain/lobby_repository.dart';

const _readLimit = Duration(seconds: 12);

/// `dart:io` implementation: manifest over HTTP, directory over WebSocket.
class SocketLobbyRepository implements LobbyRepository {
  SocketLobbyRepository({required this.origin, this.preferences});

  final Uri origin;
  final KeyValueStore? preferences;
  HttpClient? _client;
  late final Future<String> _storedMember = _readMember();

  HttpClient get _http =>
      _client ??= HttpClient()..connectionTimeout = const Duration(seconds: 8);

  @override
  Future<LobbyManifest> readManifest() async {
    final data = await readSiteManifest(origin, _http, _readLimit);
    final published = data['games'] as Map<String, dynamic>;
    final shared = data['shared'] as Map<String, dynamic>;
    final spare = shared['netplayRelayFallbacks'];
    return LobbyManifest(
      gameIds: {
        for (final entry in published.entries)
          if (entry.value case {'multiplayerRuntime': final String path}
              when path.isNotEmpty)
            entry.key,
      },
      relays: [shared['netplayRelay'], if (spare is List) ...spare.take(3)],
    );
  }

  @override
  Future<String> member() => _storedMember;

  Future<String> _readMember() async {
    final storage = preferences;
    final created = const Uuid().v4();
    if (storage == null) return created;
    final key = 'lobby.memberId.${origin.origin}';
    try {
      final saved = await storage.getString(key);
      if (saved != null && memberIdFormat.hasMatch(saved)) return saved;
      await storage.setString(key, created);
    } on Exception {
      // The current launch can still use its in-memory identity.
    }
    return created;
  }

  @override
  Future<LobbyChannel> connect(Uri relay, {required String member}) async {
    final url = relay.replace(
      queryParameters:
          {...relay.queryParameters, 'directory': '1', 'member': member}
            ..removeWhere(
              (key, _) => const [
                'room',
                'run',
                'lobby',
                'player',
                'signal',
                'spectator',
                'diagnostic',
              ].contains(key),
            ),
      fragment: '',
    );
    final pending = WebSocket.connect(
      url.toString(),
      headers: {'Origin': origin.origin},
      customClient: _http,
    );
    try {
      return _SocketLobbyChannel(await pending.timeout(_readLimit));
    } on TimeoutException {
      pending.then((socket) => socket.close()).ignore();
      rethrow;
    }
  }

  @override
  void close() => _client?.close(force: true);
}

class _SocketLobbyChannel implements LobbyChannel {
  _SocketLobbyChannel(this._socket);

  final WebSocket _socket;

  @override
  late final Stream<Map<String, dynamic>> frames = _socket.expand(_decode);

  static Iterable<Map<String, dynamic>> _decode(dynamic event) {
    if (event is! String || event.length > 2 * 1024 * 1024) return const [];
    try {
      final decoded = jsonDecode(event);
      return decoded is Map<String, dynamic> ? [decoded] : const [];
    } on FormatException {
      return const [];
    }
  }

  @override
  void requestRefresh(String product) =>
      _socket.add(jsonEncode({'type': 'refresh', 'product': product}));

  @override
  void requestRelease(String recoveryToken) => _socket.add(
    jsonEncode({'type': 'release-membership', 'recoveryToken': recoveryToken}),
  );

  @override
  Future<void> close() => _socket.close(WebSocketStatus.normalClosure);
}
