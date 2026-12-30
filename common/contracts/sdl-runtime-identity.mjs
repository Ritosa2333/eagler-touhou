const requiredFunctions = {
  th075: ['th075_initialize', 'th075_key', 'th075_keys_clear', 'th075_tick'],
  th08: ['sdl_game_initialize'],
  th09: ['th09_game_open', 'th09_peer_url_buffer', 'th09_peer_connect', 'th09_peer_state', 'th09_network_room_begin'],
  th10: ['graphics_allocate', 'application_original_options'],
};

export function hasSdlRuntimeContract(game) {
  return Object.hasOwn(requiredFunctions, game);
}

export function inspectSdlRuntime(bytes, game, profile, features, labExports = []) {
  const validProfile = game === 'th09' ? profile === 'shared'
    : ['sdl3', 'multiplayer', 'multiplayer-fixtures', 'presentation-lab'].includes(profile);
  if (!hasSdlRuntimeContract(game) || !validProfile) {
    throw Error('Unknown SDL runtime: ' + game + '/' + profile);
  }
  const wasm = new WebAssembly.Module(bytes);
  const exports = WebAssembly.Module.exports(wasm);
  const functions = new Set(exports.filter(item => item.kind === 'function').map(item => item.name));
  const names = exports.map(item => item.name);
  const multiplayer = names.filter(name => name.startsWith('multiplayer_') || name.startsWith('th075_mp_'));
  const fixtures = names.filter(name => name.startsWith('mp_fixture_'));
  const context = game + '/' + profile + ': ';
  if ((fixtures.length > 0) !== (profile === 'multiplayer-fixtures')) {
    throw Error(context + (fixtures.length ? 'Fixture mutation export cannot be packaged: ' + fixtures[0]
      : 'Missing fixture exports'));
  }
  if (profile === 'presentation-lab') {
    for (const name of labExports) {
      if (!functions.has(name)) throw Error(context + 'Diagnostic build is missing ' + name);
    }
  } else {
    const diagnostic = names.find(name => name.startsWith('presentation_lab_') || name.startsWith('audit_') ||
      name.startsWith('th075_probe_') || name.startsWith('th09_probe_') || name === 'th09_title_open');
    if (diagnostic) throw Error(context + 'Production build contains diagnostic export ' + diagnostic);
  }
  if (profile === 'multiplayer' || profile === 'multiplayer-fixtures') {
    if (!['open', 'name', 'peer'].every(key => functions.has('eagler_room_hud_' + key))) {
      throw Error(context + 'The multiplayer engine is missing the room HUD');
    }
    const entries = game === 'th075' ? ['th075_mp_begin', 'th075_mp_poll', 'th075_mp_end']
      : ['multiplayer_connect', 'sdl_files_variant'];
    for (const name of entries) {
      if (!functions.has(name)) throw Error(context + 'Missing multiplayer function ' + name);
    }
  } else if (multiplayer.length || (profile !== 'shared' && names.some(name => name.startsWith('eagler_room_hud_')))) {
    throw Error(context + 'Unexpected multiplayer exports');
  }
  for (const entry of requiredFunctions[game]) {
    if (!functions.has(entry)) throw Error(context + 'Missing game function ' + entry);
  }
  if (functions.has('practice_enable') !== (features?.thprac === true)) {
    throw Error(context + 'THPrac declaration does not match the native capability');
  }
  return {wasm, names, multiplayer, fixtures};
}
