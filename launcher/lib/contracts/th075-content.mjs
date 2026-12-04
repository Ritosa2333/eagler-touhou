import {loadCompiledContract} from './load-compiled-contract.mjs';

const contract = await loadCompiledContract('th075-content');
export const {CONTENT_SCHEMA, CONTENT_LAYOUT, storyResource, validGameplayIdentity,
  gameplayIdentity, gameplayIdentityFromEntries, parseContentBundle, openContentBundle} = contract;
