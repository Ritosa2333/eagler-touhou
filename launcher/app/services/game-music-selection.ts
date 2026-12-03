import {componentFileIds} from '../../package/package-generation.mjs';
import {PRODUCT_GAMES, type ProductId} from '../../src/contracts/product-catalog.mts';
import type {PackageDescriptor} from '../../src/contracts/package-read-models.mts';

export function includesOggTrack(productId: ProductId | undefined, path: string) {
  // The shared TH05 package also serves the single-player Music Room.
  return productId !== 'th05mp' || !/(?:^|\/)room-[^/]+\.ogg$/i.test(path);
}

export function runtimeOggFileIds(descriptor: PackageDescriptor, productId?: ProductId) {
  const policy = PRODUCT_GAMES[descriptor.game].musicRuntime;
  const startup: readonly string[] = 'startupTracks' in policy && Array.isArray(policy.startupTracks) ? policy.startupTracks : [];
  const rank = (id: string) => {
    const index = startup.indexOf(descriptor.files[id].target.split('/').at(-1)!);
    return index < 0 ? startup.length : index;
  };
  return componentFileIds(descriptor, 'ogg').filter(id => includesOggTrack(productId, descriptor.files[id].target))
    .sort((a, b) => rank(a) - rank(b));
}
