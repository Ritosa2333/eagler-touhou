import {loadCompiledContract} from './load-compiled-contract.mjs';

const contract = await loadCompiledContract('th075-content');
export const {CONTENT_SCHEMA, CONTENT_LAYOUT, RESOURCE_SCHEMA, RESOURCE_LAYOUT, RESOURCE_COMPRESSION_OPTIONS, SPLIT_SCHEMA, resourceFileName, validateResourceIndex, storyResource, validGameplayIdentity,
  gameplayIdentity, gameplayIdentityFromEntries, parseContentBundle, openContentBundle} = contract;
