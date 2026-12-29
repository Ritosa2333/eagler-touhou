// Observe the real standalone game instance without a debug API in the runtime.
export function observeCore(){
  const instantiate=WebAssembly.instantiate;
  WebAssembly.instantiate=async function(...args){
    const result=await instantiate.apply(this,args);
    const core=(result.instance??result).exports;
    if(core?.th_get)window.th01Native={core};
    return result;
  };
}
