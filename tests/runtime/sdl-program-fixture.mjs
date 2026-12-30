export const roomHud = ['eagler_room_hud_open', 'eagler_room_hud_name', 'eagler_room_hud_peer'];

export function programFunctions(game, variant) {
  if (game === 'th075') {
    return ['th075_initialize', 'th075_key', 'th075_tick', 'th075_keys_clear',
      ...(variant === 'multiplayer' ? ['th075_mp_begin', 'th075_mp_poll', 'th075_mp_end', ...roomHud] : [])];
  }
  return [
    ...(game === 'th08' ? ['sdl_game_initialize'] : ['graphics_allocate', 'application_original_options']),
    ...(variant === 'multiplayer' ? [...roomHud, 'multiplayer_connect', 'sdl_files_variant'] : []),
  ];
}

export function wasmFixture(names = [], tag = '') {
  function leb(value) {
    const bytes = [];
    do {
      const byte = value & 127;
      value >>>= 7;
      bytes.push(value ? byte | 128 : byte);
    } while (value);
    return bytes;
  }
  const text = value => {const bytes=Buffer.from(value);return [...leb(bytes.length),...bytes];};
  const section=(id,bytes)=>[id,...leb(bytes.length),...bytes];
  return Buffer.from([0,97,115,109,1,0,0,0,
    ...section(0,[...text('fixture-variant'),...Buffer.from(tag)]),
    ...section(1,[1,0x60,0,0]),
    ...section(3,[...leb(names.length),...names.map(()=>0)]),
    ...section(7,[...leb(names.length),...names.flatMap((name,index)=>[...text(name),0,...leb(index)])]),
    ...section(10,[...leb(names.length),...names.flatMap(()=>[2,0,0x0b])])]);
}
