import {loadCompiledContract} from './load-compiled-contract.mjs';
const contract=await loadCompiledContract('runtime-fonts');
export const {sharedRuntimeFontPath,assertRuntimeFontAsset}=contract;
