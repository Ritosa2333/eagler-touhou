part of 'room_page.dart';

extension on _RoomPageState {
  // Directory updates can precede or follow the room snapshot. Only bind a
  // membership observed while seated. A replacement in the same room cannot
  // take over this binding until the room confirms the new seat.
  void _rememberMembership() {
    final room = _session;
    final member = widget.directory.viewState.membership;
    if (room == null ||
        !room.connected ||
        room.localSeat == null ||
        member == null ||
        member.token == null ||
        member.code != room.code ||
        member.product != room.game.multiplayerProduct ||
        member == _confirmedMembership?.member ||
        room.seatRevision == _confirmedMembership?.revision) {
      return;
    }
    _confirmedMembership = (revision: room.seatRevision, member: member);
  }

  void _releaseDisconnectedSeat() {
    final room = _session;
    final member = _confirmedMembership?.member;
    final directory = widget.directory;
    if (room?.connection == RoomConnection.reconnecting &&
        room?.snapshot?.waiting == true &&
        room?.localSeat != null &&
        member != null &&
        directory.canReleaseMembership &&
        directory.viewState.membership == member) {
      // A disconnect already closed the room socket. Send the explicit
      // departure over the directory without waiting for a new connection.
      unawaited(directory.releaseMembership());
    }
  }

  Widget _actions(
    BuildContext context,
    RoomSession room,
    RoomSnapshot snapshot,
  ) {
    final connected = room.connected && !_leaving;
    final seated = room.localSeat != null;
    final strings = context.strings;
    final watchLabel = room.watching
        ? strings.roomLeaveSpectator
        : strings.roomWatch;
    final watch = connected && (!seated || snapshot.waiting)
        ? room.watching
              ? room.stopSpectating
              : room.spectate
        : null;
    final width = MediaQuery.sizeOf(context).width;
    final narrow = width <= 370;
    const compactPadding = EdgeInsets.symmetric(horizontal: 12);
    final launchLabel = room.watching
        ? strings.roomWatchGame
        : strings.startGame;
    final safePadding = MediaQuery.paddingOf(context);
    final available =
        width -
        math.max(_roomGutter, safePadding.left) -
        math.max(_roomGutter, safePadding.right);
    const spacing = 8.0;
    const iconTarget = 48.0;
    final launchButtonWidth = narrow
        ? roomButtonWidth(context, launchLabel, compactPadding.horizontal + 26)
        : 0.0;
    final leaveSeatWidth = roomButtonWidth(
      context,
      strings.roomLeaveSeat,
      compactPadding.horizontal,
    );
    final compactLeaveSeat =
        narrow &&
        seated &&
        snapshot.waiting &&
        leaveSeatWidth + launchButtonWidth + iconTarget + 2 * spacing >
            available;
    final textOnlyLaunch =
        compactLeaveSeat &&
        launchButtonWidth + 2 * (iconTarget + spacing) > available;
    final launch = connected && !_launching ? () => _launch(room) : null;
    final colors = Theme.of(context).colorScheme;
    final secondary = TextButton.styleFrom(
      foregroundColor: colors.onSurface,
      padding: compactPadding,
      minimumSize: const Size(0, 44),
      shape: LauncherShape.sm,
    );
    final primary = FilledButton.styleFrom(
      padding: compactPadding,
      minimumSize: const Size(0, 44),
      shape: LauncherShape.sm,
    );
    return Material(
      color: colors.surfaceContainerLow,
      child: SafeArea(
        top: false,
        minimum: const EdgeInsets.symmetric(
          horizontal: _roomGutter,
          vertical: 6,
        ),
        child: Center(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints.tightFor(width: _roomMaxWidth),
            child: Wrap(
              alignment: width >= 820
                  ? WrapAlignment.end
                  : WrapAlignment.center,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: spacing,
              runSpacing: 4,
              children: [
                if (connected && room.canChooseStartupRoute)
                  LauncherSelect<String>(
                    label: strings.roomStartupRoute,
                    value: snapshot.seatRoutes[room.localSeat] ?? 'auto',
                    labels: {
                      for (final route in snapshot.startupRoutes)
                        route: switch (route) {
                          'auto' => strings.roomRouteAuto,
                          'direct' => strings.roomRouteDirect,
                          'turn' => 'TURN',
                          _ => 'Swarm',
                        },
                    },
                    onChanged: (route) {
                      if (route != null) room.setStartupRoute(route);
                    },
                  ),
                if (seated && snapshot.waiting)
                  if (compactLeaveSeat)
                    IconButton(
                      tooltip: strings.roomLeaveSeat,
                      onPressed: connected ? room.standUp : null,
                      style: IconButton.styleFrom(
                        foregroundColor: colors.onSurface,
                      ),
                      icon: const Icon(Icons.event_seat_outlined),
                    )
                  else
                    TextButton(
                      onPressed: connected ? room.standUp : null,
                      style: secondary,
                      child: Text(strings.roomLeaveSeat),
                    ),
                if (narrow && seated)
                  IconButton(
                    tooltip: watchLabel,
                    onPressed: watch,
                    style: IconButton.styleFrom(
                      foregroundColor: colors.onSurface,
                    ),
                    icon: const Icon(LucideIcons.eye),
                  )
                else
                  TextButton(
                    onPressed: watch,
                    style: secondary,
                    child: Text(watchLabel),
                  ),
                if (seated || room.watching && room.watchReady)
                  if (textOnlyLaunch)
                    FilledButton(
                      onPressed: launch,
                      style: primary,
                      child: Text(launchLabel),
                    )
                  else
                    FilledButton.icon(
                      onPressed: launch,
                      style: width < 500 ? primary : null,
                      icon: const Icon(Icons.play_arrow),
                      label: Text(launchLabel),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
