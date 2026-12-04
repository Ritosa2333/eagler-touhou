// Read-only support for the former Emscripten containers. New builds never use
// these offsets or generate a padded DATA file.
export const legacySlots = {
  th06: [['/eagler-hitbox.png',40500],['/紅魔郷CM.DAT',935275],['/紅魔郷ED.DAT',2017777],
    ['/紅魔郷IN.DAT',760223],['/紅魔郷MD.DAT',306003],['/紅魔郷ST.DAT',2964458],['/紅魔郷TL.DAT',1040706]],
  th07: [['/th07.dat',23829135]],
};
const legacyLayouts = {
  th06:'sha256-76aa8caba0fe81153fb27d4f46ab2bbb37288526fc3507b98702687c949d6e00',
  th07:'sha256-4b437bfce0ee44c23ab95d7ede7a00cfefdf980df10a006c6e2ab9875c183433',
};

export const legacyPreloadPath = (game, path) => !!legacySlots[game] && path === `${game}.data`;

export function legacyPreloadGameData(game, data) {
  const slots = legacySlots[game];
  return !!slots && data?.bytes === slots.reduce((sum,[,bytes])=>sum+bytes,0) &&
    (data.layout===undefined || data.layout===legacyLayouts[game]);
}

export function isLegacyPreloadPackage(generation) {
  const descriptor = generation?.descriptor, id = descriptor?.runtimeRequirement?.dataFile;
  const primary = descriptor?.files?.[id];
  return !!legacySlots[descriptor?.game] && !!primary && /\.data$/i.test(primary.target) &&
    descriptor.runtimeRequirement.dataLayout===legacyLayouts[descriptor.game];
}
