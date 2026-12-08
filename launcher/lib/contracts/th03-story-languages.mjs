import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract=await loadCompiledContract('th03-story-languages');
export const {availableStoryLanguages,assertStoryText,storyLanguages}=contract;
