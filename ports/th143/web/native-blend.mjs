// EXE 00479d50: D3D9 blend factors/op translated without changing draw order.
export function nativeBlend(gl){
 const minmax=gl.getExtension('EXT_blend_minmax');
 const factors=[[gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA],[gl.SRC_ALPHA,gl.ONE],[gl.SRC_ALPHA,gl.ONE],[gl.ONE,gl.ZERO],[gl.ONE_MINUS_DST_COLOR,gl.ONE_MINUS_SRC_COLOR],[gl.DST_COLOR,gl.ZERO],[gl.ONE_MINUS_SRC_COLOR,gl.ONE_MINUS_SRC_ALPHA],[gl.DST_ALPHA,gl.ONE_MINUS_DST_ALPHA],[gl.SRC_ALPHA,gl.ONE],[gl.SRC_ALPHA,gl.ONE]];
 return mode=>{const pair=factors[mode];if(!pair)throw Error(`Unknown native blend ${mode}`);if(mode>=8&&!minmax)throw Error('EXT_blend_minmax required by original animation');gl.blendEquation(mode===2?gl.FUNC_REVERSE_SUBTRACT:mode===8?minmax.MIN_EXT:mode===9?minmax.MAX_EXT:gl.FUNC_ADD);gl.blendFunc(...pair);};
}
