// 0040a380: clear destination alpha; accumulate each strip's alpha squared;
// finally blend screenswitch.anm 11 with DEST_ALPHA / INV_DEST_ALPHA.
// The browser's opaque default framebuffer has no dependable alpha storage,
// so retain that same mask in a separate RGBA attachment.
export function createScreenTransitionPass(gl,width,height){
 let texture=null,framebuffer=null;
 // Keep both active shader samplers complete even before the first switch.
 const dummy=gl.createTexture();gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,dummy);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));gl.activeTexture(gl.TEXTURE0);
 function allocate(){
  if(texture)return;
  texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  framebuffer=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Screen transition mask framebuffer is incomplete');
 }
 return {
  event(mode){
   if(mode===1){
    // The previous composite leaves the mask on sampler 1. Unbind it before
    // attaching its framebuffer: WebGL forbids read/write feedback even if
    // a shader branch would not fetch that sampler for these mask batches.
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,dummy);gl.activeTexture(gl.TEXTURE0);
    allocate();gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.disable(gl.SCISSOR_TEST);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
   }
   else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  },
  apply(mode){
   if(mode===1){gl.blendEquation(gl.FUNC_ADD);gl.blendFuncSeparate(gl.ZERO,gl.ONE,gl.SRC_ALPHA,gl.ONE);}
   else if(mode===2){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texture);gl.activeTexture(gl.TEXTURE0);}
  }
 };
}
