// 0047a189/197/1a5/1b3 use x87 FRNDINT (nearest, ties to even) for mode0.
export function nativeShakeRound(value){
 const lower=Math.floor(value),fraction=value-lower;
 return fraction<.5?lower:fraction>.5?lower+1:(lower%2===0?lower:lower+1);
}

// Supervisor draw callbacks 15/25/42 copy the intermediate scene textures.
// The first two copies retain the 408x472 raster; callback42 enlarges it to
// the physical viewport, then adds its own unscaled camera-3 pixel offset.
// ASCII callback51 (0040b160 -> 0040c460) selects the unshaken fullscreen
// camera before callback54, so that final copy contributes no displacement.
export function nativeShakeComposite(priority,logicalX,logicalY,rasterScale=2){
 const copies=(priority<15?1:0)+(priority<25?1:0)+(priority<42?1/rasterScale:0);
 return [nativeShakeRound(logicalX)*copies,nativeShakeRound(logicalY)*copies];
}
