import {componentFileIds} from '../../package/package-generation.mjs';
import {isTh075Resources} from '../../package/th075-resources.mjs';
import {PRODUCT_GAMES, isMultiplayerProductId, type ProductId, type GameId} from '../../src/contracts/product-catalog.mts';
import type {PackageDescriptor, InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import type {MusicMode} from '../../src/launcher/game-preferences.mts';

export function installedMusicPreference(game: GameId, includeMusic: boolean, midiAvailable: boolean): MusicMode {
  return includeMusic ? game === 'th03' ? 'ogg-akyu' : 'ogg-stream' : midiAvailable ? 'midi' : 'none';
}

export interface OggStartupOptions {
  productId?: ProductId;
  music?: string;
  completeSet?: boolean;
  room?: boolean;
  spectator?: boolean;
  replay?: boolean;
}

/** The th075 resource reader fetches verified tracks when native playback opens them. */
export function usesOnDemandOgg(generation: InstalledPackageGeneration | null | undefined, productId?: ProductId) {
  if (!generation || !isTh075Resources(generation)) return false;
  const ids = runtimeOggFileIds(generation.descriptor, productId);
  return ids.length > 0 && ids.every(id => {
    const file = generation.descriptor.files[id];
    return !!file.sha256 && typeof file.bytes === 'number' && Number.isSafeInteger(file.bytes) && file.bytes > 0;
  });
}

export function requiresCompleteOgg(game: GameId, options: OggStartupOptions = {}) {
  const policy = PRODUCT_GAMES[game].musicRuntime;
  return options.completeSet === true ||
    ('requiresCompleteOgg' in policy && policy.requiresCompleteOgg === true &&
      !('progressiveMultiplayer' in policy && policy.progressiveMultiplayer === true && options.productId && isMultiplayerProductId(options.productId))) ||
    options.music === 'ogg-akyu' && ['th01', 'th02', 'th03', 'th04'].includes(game) ||
    game === 'th14' && (options.productId === 'th14mp' || options.room === true && options.spectator === true) ||
    game === 'th09' && (options.productId === 'th09mp' || options.room === true || options.replay === true);
}

export function oggStartup(generation: InstalledPackageGeneration, options: OggStartupOptions = {}) {
  const declared = runtimeOggFileIds(generation.descriptor, options.productId);
  const completeSet = requiresCompleteOgg(generation.game, options);
  const fileIds = completeSet ? declared : declared.slice(0, 2);
  return {fileIds, completeSet, ready: fileIds.length > 0 && fileIds.every(id => !!generation.files[id]?.objectId)};
}

export function includesOggTrack(productId: ProductId | undefined, path: string) {
  // The shared TH05 package also serves the single-player Music Room.
  return productId !== 'th05mp' || !/(?:^|\/)room-[^/]+\.ogg$/i.test(path);
}

export function runtimeOggFileIds(descriptor: PackageDescriptor, productId?: ProductId) {
  const policy = PRODUCT_GAMES[descriptor.game].musicRuntime;
  const startup: readonly string[] = 'startupTracks' in policy && Array.isArray(policy.startupTracks) ? policy.startupTracks : [];
  const rank = (id: string) => {
    const file = descriptor.files[id].target.split('/').at(-1)!;
    const index = startup.indexOf(descriptor.runtimeRequirement?.retailPcm === 1 ? file.replace(/\.wav$/, '.ogg') : file);
    return index < 0 ? startup.length : index;
  };
  return componentFileIds(descriptor, 'ogg').filter(id => includesOggTrack(productId, descriptor.files[id].target))
    .sort((a, b) => rank(a) - rank(b));
}
