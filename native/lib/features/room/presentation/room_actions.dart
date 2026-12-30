part of 'room_page.dart';

extension on _RoomPageState {
  Future<void> _chooseLoadout(RoomSession room, int? index) async {
    if (_launching || _leaving || index == null || !room.setLoadout(index)) {
      return;
    }
    try {
      await widget.launcher.preferences.saveRoomLoadout(room.game, index);
    } on Exception {
      if (mounted) _notice(context.strings.inputSaveFailed);
    }
  }

  Widget _loadoutControls(BuildContext context, RoomSession room) {
    final language = bundledLanguage(Localizations.localeOf(context));
    final rules = room.game.multiplayerRules!;
    return Wrap(
      alignment: WrapAlignment.center,
      spacing: 8,
      runSpacing: 4,
      children: [
        for (final field in rules.loadoutChoices(room.loadout, language))
          LauncherSelect<int>(
            label: field.title,
            value: room.loadout,
            labels: field.labels,
            onChanged: room.canChangeLoadout && !_launching && !_leaving
                ? (value) => _chooseLoadout(room, value)
                : null,
          ),
      ],
    );
  }

  Future<void> _copyCode() async {
    await Clipboard.setData(ClipboardData(text: widget.request.code));
    if (mounted) _notice(context.strings.roomCodeCopied);
  }

  Future<void> _copyInvite(RoomSession session) async {
    final language = bundledLanguage(Localizations.localeOf(context));
    final address = RoomRequest(
      game: session.game,
      code: session.code,
    ).inviteLink(widget.directory.origin, language);
    await Clipboard.setData(ClipboardData(text: address.toString()));
    if (mounted) _notice(context.strings.roomInviteCopied);
  }

  void _releaseDisconnectedSeat() {
    final seat = _session?.disconnectedSeat;
    if (seat == null) return;
    widget.directory.releaseDisconnectedSeat(
      seat.relay,
      seat.current,
      previous: seat.previous,
    );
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
    final launch = connected && !_launching && !room.loadoutPending
        ? () => _launch(room)
        : null;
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
