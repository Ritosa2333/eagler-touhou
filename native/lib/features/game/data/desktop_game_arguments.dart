part of 'desktop_game_session.dart';

List<String> desktopGameArguments(
  NativeLaunchProfile profile,
  Map<String, Object> settings, {
  required String locale,
  required String archive,
  required String save,
  required String content,
  required String? replay,
  required bool room,
  String? touchConfig,
  String? languagePack,
  String? musicDirectory,
}) {
  final has = profile.flags.contains;
  return [
    '--archive',
    _nativePath(archive),
    '--save',
    _nativePath(save),
    '--content',
    _nativePath(content),
    if (languagePack != null) ...['--language-pack', _nativePath(languagePack)],
    if (musicDirectory != null && settings['music'] != 'none') ...[
      '--music-dir',
      _nativePath(musicDirectory),
    ],
    if (settings['music'] == 'none') '--no-music',
    if (has('renderScale')) ...[
      '--render-scale',
      settings['renderScale'] == 2 ? '2' : '1',
    ],
    if (has('highRefresh') && settings['frameLimit60Enabled'] == false)
      '--high-refresh',
    if (has('fullMusic') && settings['music'] == 'ogg-full') '--full-music',
    if (has('oggFull') && settings['music'] == 'ogg-full') '--ogg-full',
    if (has('hitbox') && settings['alwaysHitbox'] == true) '--always-hitbox',
    if (has('limit60') &&
        !has('highRefresh') &&
        settings['frameLimit60Enabled'] != false)
      '--limit-presentation-to-60',
    if (has('vsync') && settings['vsyncEnabled'] == false) '--no-vsync',
    if (has('practice')) ...[
      if (settings['thpracEnabled'] == false) '--no-thprac',
      '--thprac-locale',
      locale.startsWith('ja')
          ? 'ja'
          : locale.startsWith('en')
          ? 'en'
          : 'chs',
    ],
    if (replay != null) ...[
      '--replay',
      has('replayFileName')
          ? File(replay).uri.pathSegments.last
          : _nativePath(replay),
      if (profile.replayTiming == 'uncapped') '--paced',
    ],
    if (touchConfig != null) ...['--touch-config', _nativePath(touchConfig)],
    if (room) '--launcher-room',
  ];
}
