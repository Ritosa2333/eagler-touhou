import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract=await loadCompiledContract('competition');
export const {COMPETITIONS}=contract;
