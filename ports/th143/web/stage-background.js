import {nativeBlend} from './native-blend.mjs';
// Render original STD quads using perspective-correct UV interpolation.
export function createStageBackground(){
 const canvas=document.createElement('canvas');canvas.width=768;canvas.height=896;
 const gl=canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true});
 if(!gl)throw Error('关卡背景需要 WebGL');
 const applyBlend=nativeBlend(gl);
 function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
 const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,`attribute vec4 position;attribute vec2 texcoord;attribute vec4 color;varying highp vec2 uv;varying mediump vec4 tint;varying mediump float depth;void main(){gl_Position=position;depth=position.w;uv=texcoord;tint=color;}`));
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision highp float;uniform sampler2D image;uniform float manualWrap;uniform float pointFilter;uniform vec4 wrapParams;uniform vec2 fogRange;uniform vec3 fogColor;uniform float fogEnabled;uniform float alphaTest;varying highp vec2 uv;varying mediump vec4 tint;varying mediump float depth;float address(float p,float n,float mode){if(mode<.5)return mod(p,n);if(mode<1.5)return clamp(p,0.,n-1.);float q=mod(p,2.*n);return min(q,2.*n-1.-q);}
vec4 texel(vec2 p){vec2 q=vec2(address(p.x,wrapParams.z,wrapParams.x),address(p.y,wrapParams.w,wrapParams.y));return texture2D(image,(q+.5)/wrapParams.zw);}
void main(){vec4 sampleColor;if(manualWrap>.5){vec2 p=uv*wrapParams.zw-.5,base=floor(p),f=fract(p);sampleColor=pointFilter>.5?texel(floor(uv*wrapParams.zw)):mix(mix(texel(base),texel(base+vec2(1.,0.)),f.x),mix(texel(base+vec2(0.,1.)),texel(base+vec2(1.,1.)),f.x),f.y);}else sampleColor=texture2D(image,uv);vec4 pixel=sampleColor*tint;if(alphaTest>0.&&pixel.a<=0.)discard;float fog=mix(1.,clamp((fogRange.y-depth)/max(.0001,fogRange.y-fogRange.x),0.,1.),fogEnabled);gl_FragColor=vec4(mix(fogColor,pixel.rgb,fog),pixel.a);}`));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
 for(const [name,size,offset]of [['position',4,0],['texcoord',2,16],['color',4,24]]){const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset);}
 gl.uniform1i(gl.getUniformLocation(program,'image'),0);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
 const pointFilterLoc=gl.getUniformLocation(program,'pointFilter'),fogLoc=gl.getUniformLocation(program,'fogRange'),fogColorLoc=gl.getUniformLocation(program,'fogColor'),fogEnabledLoc=gl.getUniformLocation(program,'fogEnabled'),alphaTestLoc=gl.getUniformLocation(program,'alphaTest'),manualWrapLoc=gl.getUniformLocation(program,'manualWrap'),wrapParamsLoc=gl.getUniformLocation(program,'wrapParams');const gpuTextures=new Map(),white={width:1,height:1,rgba:new Uint8Array([255,255,255,255])};let vertexData=new Float32Array(0);
 return {canvas,draw(runtime,textures){
  // The main renderer takes ownership after observing -427 once. Keep this
  // standalone path for old runtimes and the original-texture pixel oracle.
  if(canvas.nativeDrawCommands)return;
  const count=runtime._stage_bg_commands(),ptr=runtime._stage_bg_buffer()/4,heap=runtime.HEAPF32;
  const fogPtr=runtime._stage_bg_fog()/4;gl.uniform2f(fogLoc,heap[fogPtr],heap[fogPtr+1]);gl.uniform3f(fogColorLoc,heap[fogPtr+2],heap[fogPtr+3],heap[fogPtr+4]);gl.viewport(0,0,canvas.width,canvas.height);gl.depthMask(true);gl.clearColor(heap[fogPtr+5],heap[fogPtr+6],heap[fogPtr+7],1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  if(vertexData.length<count*30)vertexData=new Float32Array(count*30);
  for(let i=0;i<count;i++)vertexData.set(heap.subarray(ptr+i*31+1,ptr+i*31+31),i*30);
  gl.bufferData(gl.ARRAY_BUFFER,vertexData.subarray(0,count*30),gl.DYNAMIC_DRAW);
  for(let i=0;i<count;){
   const p=ptr+i*31,rawPacked=heap[p],packed=Math.abs(rawPacked),key=packed%8000,flags=Math.floor(packed/8000),blend=flags&15,image=key===7999?white:textures.get(key);let end=i+1;while(end<count&&heap[ptr+end*31]===rawPacked)end++;if(!image){i=end;continue;}
   if(flags&1024)gl.disable(gl.DEPTH_TEST);else gl.enable(gl.DEPTH_TEST);gl.depthMask(!(flags&16));applyBlend(blend);gl.uniform1f(fogEnabledLoc,flags&32?0:1);gl.uniform1f(alphaTestLoc,blend===3?0:1);
   if(gpuTextures.get(key)?.image!==image){const old=gpuTextures.get(key);if(old)gl.deleteTexture(old.texture);const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);if(image.rgba)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gpuTextures.set(key,{texture:tex,image});}
   // day02.anm's lantern atlas is 96x256: WebGL 1 REPEAT would make it
   // incomplete and sample opaque black. Keep the native texels/UVs and use
   // the same four-texel D3D bilinear addressing as the main ANM renderer.
   gl.bindTexture(gl.TEXTURE_2D,gpuTextures.get(key).texture);const wrap=[gl.REPEAT,gl.CLAMP_TO_EDGE,gl.MIRRORED_REPEAT],wu=(flags>>6)&3,wv=(flags>>8)&3,npot=(image.width&(image.width-1))||(image.height&(image.height-1)),manual=!!npot&&(wu!==1||wv!==1);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,manual?gl.CLAMP_TO_EDGE:(wrap[wu]??gl.REPEAT));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,manual?gl.CLAMP_TO_EDGE:(wrap[wv]??gl.REPEAT));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,rawPacked<0?gl.NEAREST:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,rawPacked<0?gl.NEAREST:gl.LINEAR);gl.uniform1f(pointFilterLoc,rawPacked<0?1:0);gl.uniform1f(manualWrapLoc,manual?1:0);gl.uniform4f(wrapParamsLoc,wu,wv,image.width,image.height);gl.drawArrays(gl.TRIANGLES,i*3,(end-i)*3);i=end;
  }
 }};
}
