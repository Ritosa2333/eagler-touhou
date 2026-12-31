import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract=await loadCompiledContract('th04-content');
export const {REQUIRED,DATA_LAYOUT_SPEC,encodeContent,decodeContent}=contract;
