import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract=await loadCompiledContract('th03-content');
export const {replayPatchPath,replayPatchTitleHash,replayPatchTextHash,obsoleteGlyphAsset,stripReplayPatchPauseLetters}=contract;
