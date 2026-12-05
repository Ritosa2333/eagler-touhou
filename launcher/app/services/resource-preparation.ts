import {gameIdForProduct, isMultiplayerProductId, multiplayerConfigForProduct, type ProductId} from '../../src/contracts/product-catalog.mts';
import type {SiteManifest} from '../../src/contracts/site-manifest.mts';
import type {CurrentPackageGeneration} from '../../src/contracts/package-read-models.mts';
import {originalResourcesRequireImport} from '../../src/contracts/resource-mode.mts';
import type {MultiplayerResourceMode} from '../../src/launcher/multiplayer-preferences.mts';

/** Product capabilities choose installation modes; imported bytes stay local. */
export function resourcePreparationModes(product: ProductId, host: SiteManifest | null): readonly MultiplayerResourceMode[] {
  if (!isMultiplayerProductId(product)) return ['normal'];
  const policy = multiplayerConfigForProduct(product)?.resourcePreparation;
  if (!policy) return ['normal'];
  const game = gameIdForProduct(product), available = !!host?.games[game]?.[policy.manifest] && !originalResourcesRequireImport(host, game);
  return policy.modes.filter(mode => mode !== 'lazy' || available);
}

export function usesLazyResources(product: ProductId, host: SiteManifest | null, current: CurrentPackageGeneration, selected?: MultiplayerResourceMode | null) {
  const modes = resourcePreparationModes(product, host);
  if (!modes.includes('lazy')) return false;
  if (!modes.includes('normal')) return true;
  if (current.generation && current.installation?.source === 'local') return false;
  return selected === 'lazy';
}
