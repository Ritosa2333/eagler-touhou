import 'package:touhouonline/features/lobby/domain/lobby_models.dart';

/// Rooms and membership the directory last reported. Offline and loading
/// states keep showing the previous listing.
class LobbyListing {
  const LobbyListing({
    this.rooms = const [],
    this.total = 0,
    this.publishedProduct = '',
    this.globalRoomCodes = false,
    this.membership,
    this.supportsMembershipRelease = false,
  });

  static const empty = LobbyListing();

  final List<LobbyRoom> rooms;
  final int total;
  final String publishedProduct;
  final bool globalRoomCodes;
  final LobbyMembership? membership;
  final bool supportsMembershipRelease;

  LobbyListing copyWith({
    List<LobbyRoom>? rooms,
    int? total,
    String? publishedProduct,
    bool? globalRoomCodes,
    LobbyMembership? Function()? membership,
    bool? supportsMembershipRelease,
  }) => LobbyListing(
    rooms: rooms ?? this.rooms,
    total: total ?? this.total,
    publishedProduct: publishedProduct ?? this.publishedProduct,
    globalRoomCodes: globalRoomCodes ?? this.globalRoomCodes,
    membership: membership != null ? membership() : this.membership,
    supportsMembershipRelease:
        supportsMembershipRelease ?? this.supportsMembershipRelease,
  );
}

sealed class LobbyViewState {
  const LobbyViewState(this.listing);

  final LobbyListing listing;

  List<LobbyRoom> get rooms => listing.rooms;
  int get total => listing.total;
  LobbyMembership? get membership => listing.membership;
  LobbyConnection get connection;

  LobbyViewState withListing(LobbyListing listing);
}

/// Reading the manifest or waiting for the first directory frame.
class LobbyLoading extends LobbyViewState {
  const LobbyLoading([super.listing = LobbyListing.empty]);

  @override
  LobbyConnection get connection => LobbyConnection.loading;

  @override
  LobbyViewState withListing(LobbyListing listing) => LobbyLoading(listing);
}

/// Receiving directory frames. [refreshing] is true while a refresh request is
/// queued or in flight.
class LobbyLive extends LobbyViewState {
  const LobbyLive(super.listing, {this.refreshing = false});

  final bool refreshing;

  @override
  LobbyConnection get connection => LobbyConnection.live;

  @override
  LobbyViewState withListing(LobbyListing listing) =>
      LobbyLive(listing, refreshing: refreshing);
}

/// The Relay could not be reached; a retry is scheduled.
class LobbyOffline extends LobbyViewState {
  const LobbyOffline(super.listing, {required this.failure});

  final LobbyFailure failure;

  @override
  LobbyConnection get connection => LobbyConnection.offline;

  @override
  LobbyViewState withListing(LobbyListing listing) =>
      LobbyOffline(listing, failure: failure);
}

/// The manifest publishes no usable Relay or multiplayer title.
class LobbyUnconfigured extends LobbyViewState {
  const LobbyUnconfigured([super.listing = LobbyListing.empty]);

  @override
  LobbyConnection get connection => LobbyConnection.unconfigured;

  @override
  LobbyViewState withListing(LobbyListing listing) =>
      LobbyUnconfigured(listing);
}
