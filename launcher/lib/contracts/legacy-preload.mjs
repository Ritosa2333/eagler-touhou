import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract = await loadCompiledContract('legacy-preload');
export const {legacySlots, legacyPreloadPath, legacyPreloadGameData, isLegacyPreloadPackage} = contract;
