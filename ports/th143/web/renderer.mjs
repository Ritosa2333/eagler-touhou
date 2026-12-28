import {nativeBlend} from './native-blend.mjs';
import {createScreenTransitionPass} from './screen-transition-pass.mjs';
import {nativeShakeRound} from './native-shake.mjs';
// Ordered sprite batching: tint is a shader multiply, never a per-glyph
// Canvas filter/readback. Keeps the ANM command order and blend transitions.
export function createRenderer(canvas){
 // Keep the original 1280 x 960 raster detail while retaining 640 x 480 game coordinates.
 canvas.width=1280;canvas.height=960;const rasterScale=2;
 const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:false});
 if(!gl)throw Error('此版本需要 WebGL 硬件绘制');
 const applyBlend=nativeBlend(gl),screenTransition=createScreenTransitionPass(gl,canvas.width,canvas.height);
 const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
 const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec4 position;attribute vec2 texcoord;attribute vec4 color;varying vec2 uv;varying vec4 tint;varying highp float depth;void main(){gl_Position=vec4(position.x/320.-position.w,position.w-position.y/240.,position.z,position.w);depth=position.w;uv=texcoord;tint=color;}'));
 // WebGL 1 cannot repeat NPOT textures. Original ANMs include 384x448 spell
 // textures, so reproduce D3D's bilinear addressing at texel centers for these.
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision highp float;
 uniform sampler2D image;uniform sampler2D transitionMask;uniform float transitionComposite;uniform vec2 screenSize;uniform float alphaTest;uniform float pointFilter;uniform float manualWrap;uniform vec4 wrapParams;uniform float fogEnabled;uniform vec2 fogRange;uniform vec3 fogColor;
 varying vec2 uv;varying vec4 tint;varying highp float depth;
 float address(float p,float n,float mode){if(mode<.5)return mod(p,n);if(mode<1.5)return clamp(p,0.,n-1.);float q=mod(p,2.*n);return min(q,2.*n-1.-q);}
 vec4 texel(vec2 p){vec2 q=vec2(address(p.x,wrapParams.z,wrapParams.x),address(p.y,wrapParams.w,wrapParams.y));return texture2D(image,(q+.5)/wrapParams.zw);}
 void main(){vec4 sampleColor;if(manualWrap>.5){vec2 p=uv*wrapParams.zw-.5,base=floor(p),f=fract(p);sampleColor=pointFilter>.5?texel(floor(uv*wrapParams.zw)):mix(mix(texel(base),texel(base+vec2(1.,0.)),f.x),mix(texel(base+vec2(0.,1.)),texel(base+vec2(1.,1.)),f.x),f.y);}else sampleColor=texture2D(image,uv);vec4 pixel=sampleColor*tint;if(alphaTest>0.&&pixel.a<=0.)discard;float fog=mix(1.,clamp((fogRange.y-depth)/max(.0001,fogRange.y-fogRange.x),0.,1.),fogEnabled);gl_FragColor=vec4(mix(fogColor,pixel.rgb,fog),transitionComposite>.5?texture2D(transitionMask,gl_FragCoord.xy/screenSize).a:pixel.a);}`));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const transitionCompositeLoc=gl.getUniformLocation(program,'transitionComposite');gl.uniform1i(gl.getUniformLocation(program,'transitionMask'),1);gl.uniform2f(gl.getUniformLocation(program,'screenSize'),canvas.width,canvas.height);
 const pointFilterLoc=gl.getUniformLocation(program,'pointFilter'),alphaTestLoc=gl.getUniformLocation(program,'alphaTest'),manualWrapLoc=gl.getUniformLocation(program,'manualWrap'),wrapParamsLoc=gl.getUniformLocation(program,'wrapParams'),fogEnabledLoc=gl.getUniformLocation(program,'fogEnabled'),fogRangeLoc=gl.getUniformLocation(program,'fogRange'),fogColorLoc=gl.getUniformLocation(program,'fogColor');
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);for(const [name,size,offset]of [['position',4,0],['texcoord',2,16],['color',4,24]]){const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset);}gl.uniform1i(gl.getUniformLocation(program,'image'),0);gl.enable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
 // Preserve the last world render on the GPU; read pixels only when a clear saves it.
 const scenePreviewTexture=gl.createTexture(),scenePreviewFramebuffer=gl.createFramebuffer();
 gl.bindTexture(gl.TEXTURE_2D,scenePreviewTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,768,896,0,gl.RGB,gl.UNSIGNED_BYTE,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,scenePreviewFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,scenePreviewTexture,0);gl.bindFramebuffer(gl.FRAMEBUFFER,null);let scenePreviewValid=false,scenePreviewRequested=false;
 function snapshotScenePreview(){if(!scenePreviewValid)return null;const pixels=new Uint8Array(768*896*4),previous=gl.getParameter(gl.FRAMEBUFFER_BINDING);gl.bindFramebuffer(gl.FRAMEBUFFER,scenePreviewFramebuffer);gl.readPixels(0,0,768,896,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.bindFramebuffer(gl.FRAMEBUFFER,previous);
  const source=document.createElement('canvas');source.width=768;source.height=896;const context=source.getContext('2d'),image=context.createImageData(768,896);for(let y=0;y<896;y++)image.data.set(pixels.subarray((895-y)*768*4,(896-y)*768*4),y*768*4);context.putImageData(image,0,0);
  const small=document.createElement('canvas');small.width=288;small.height=336;const ctx=small.getContext('2d');ctx.drawImage(source,0,0,288,336);return {width:288,height:336,rgba:new Uint8Array(ctx.getImageData(0,0,288,336).data)};
 }
 // Native draw15/25 copies keep the 408x472 world raster. Draw42 expands
 // it to the physical target before layers20..23; draw54 crops for the HUD.
 const worldTargets=Array.from({length:2},()=>{
  const texture=gl.createTexture(),framebuffer=gl.createFramebuffer(),depth=gl.createRenderbuffer();
  gl.bindTexture(gl.TEXTURE_2D,texture);for(const field of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,field,gl.NEAREST);for(const field of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,field,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,640,480,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,640,480);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Native world framebuffer is incomplete');return {texture,framebuffer};
 });gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 const gpu=new Map(),white={width:1,height:1,rgba:new Uint8Array([255,255,255,255])};let data=new Float32Array(65536*10),used=0,batches=[],active=null,drawCalls=0,transitionMode=0,shakeX=0,shakeY=0;
 // text.anm 58/60..63 samples a 192x224 capture four times with the original RGB tints.
 const captureTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,captureTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 const pauseCanvas=document.createElement('canvas');pauseCanvas.width=192;pauseCanvas.height=224;const pauseContext=pauseCanvas.getContext('2d');let captured=false;
 // bestshot.anm @R has no embedded pixels. 004824d0 creates it at the
 // physical screen dimensions; 00446290 captures after the final draw callback.
 const photoAtlases=new Map();
 // text.anm entry 2 is the scene render target (00446460), preserved when
 // 00446240 switches to the backbuffer before layers 24..41. Photos on layer
 // 29 must never appear in their own source image, although the copy is last.
 const photoSource=document.createElement('canvas');photoSource.width=1280;photoSource.height=960;const photoSourceContext=photoSource.getContext('2d');
 function photoAtlas(key,width,height){let atlas=photoAtlases.get(key);if(!atlas||atlas.canvas.width!==width||atlas.canvas.height!==height){const c=document.createElement('canvas');c.width=width;c.height=height;atlas={canvas:c,context:c.getContext('2d'),serial:-1};photoAtlases.set(key,atlas);upload(key,c,true);}return atlas;}
 function capturePhoto(event){const [serial,key,dx,dy,cx,cy,sw,sh,angle,dw,dh,aw,ah]=event,atlas=photoAtlas(key,aw,ah);if(atlas.serial===serial)return;const ctx=atlas.context;
  ctx.save();ctx.beginPath();ctx.rect(dx,dy,dw,dh);ctx.clip();ctx.clearRect(dx,dy,dw,dh);ctx.translate(dx+dw/2,dy+dh/2);ctx.scale(dw/sw,dh/sh);ctx.rotate(-angle);
  // 00458520 maps each destination corner to center + R(angle)*sourceCorner.
  // The original framebuffer sampler wraps at the screen edge.
  for(let ty=-1;ty<=1;ty++)for(let tx=-1;tx<=1;tx++)ctx.drawImage(photoSource,tx*640-cx,ty*480-cy,640,480);
  ctx.restore();atlas.serial=serial;upload(key,atlas.canvas,true);
 }
 function upload(key,image,refresh=false){let t=gpu.get(key);if(t&&t.image===image&&!refresh)return t;if(!t){t={texture:gl.createTexture()};gpu.set(key,t);}gl.bindTexture(gl.TEXTURE_2D,t.texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);if(image.rgba)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);t.image=image;t.width=image.width;t.height=image.height;t.coordinateScale=image.coordinateScale??1;return t;}
 function batch(texture,blend,clip,wrapU=1,wrapV=1,width=1,height=1,depthWrite=null,depthAlways=false,fog=null,alphaAlways=false,pointFilter=false){if(transitionMode){clip=false;depthWrite=null;fog=null;}if(active?.texture===texture&&active.blend===blend&&active.clip===clip&&active.wrapU===wrapU&&active.wrapV===wrapV&&active.depthWrite===depthWrite&&active.depthAlways===depthAlways&&active.fog===fog&&active.alphaAlways===alphaAlways&&active.pointFilter===pointFilter&&active.transitionMode===transitionMode)return;const npot=(width&(width-1))||(height&(height-1));active={texture,blend,clip,wrapU,wrapV,width,height,depthWrite,depthAlways,fog,alphaAlways,pointFilter,transitionMode,manualWrap:!!npot&&(wrapU!==1||wrapV!==1),start:used/10,count:0};batches.push(active);}
 function vertex(x,y,u,v,r,g,b,a,z=0,homogeneousW=1){if(used+10>data.length){const bigger=new Float32Array(data.length*2);bigger.set(data);data=bigger;}data[used++]=shakeX?x+shakeX*homogeneousW:x;data[used++]=shakeY?y+shakeY*homogeneousW:y;data[used++]=z;data[used++]=homogeneousW;data[used++]=u;data[used++]=v;data[used++]=r;data[used++]=g;data[used++]=b;data[used++]=a;active.count++;}
 function rect(x,y,w,h,rotation,u0,v0,u1,v1,r,g,b,a,r2=r,g2=g,b2=b,a2=a,pivotX=x+w/2,pivotY=y+h/2,colorMode=2){const co=Math.cos(rotation),si=Math.sin(rotation);for(const n of [0,1,2,0,2,3]){const right=n===1||n===2,bottom=n>=2,px=x+(right?w:0)-pivotX,py=y+(bottom?h:0)-pivotY;vertex(pivotX+px*co-py*si,pivotY+px*si+py*co,right?u1:u0,bottom?v1:v0,(colorMode===3?bottom:right)?r2:r,(colorMode===3?bottom:right)?g2:g,(colorMode===3?bottom:right)?b2:b,(colorMode===3?bottom:right)?a2:a);}}
 // 0047c6d0 + 00445200: retain clip W so the GPU interpolates UVs in
 // perspective and clips triangles crossing the near plane, instead of dividing early.
 function spatialRect(x,y,w,h,rotation,u0,v0,u1,v1,r,g,b,a,state){
  const [rx,ry,order,z,anchorX,anchorY,,cameraHeight]=state,angles=[rx,ry,rotation],axes=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][order]??[0,1,2],distance=cameraHeight*.5/Math.tan(Math.PI/12),near=1,far=10000;
  for(const n of [0,1,2,0,2,3]){const right=n===1||n===2,bottom=n>=2;let px=((right?1:0)-(anchorX===0?.5:anchorX===1?0:1))*w,py=((bottom?1:0)-(anchorY===0?.5:anchorY===1?0:1))*h,pz=0;
   for(const axis of axes){const co=Math.cos(angles[axis]),si=Math.sin(angles[axis]);if(axis===0){const ny=py*co-pz*si;pz=py*si+pz*co;py=ny;}else if(axis===1){const nx=px*co+pz*si;pz=-px*si+pz*co;px=nx;}else{const nx=px*co-py*si;py=px*si+py*co;px=nx;}}
   const depth=distance-z-pz,clipW=depth/distance,clipZ=((far+near)*depth-2*far*near)/((far-near)*distance);vertex(320*clipW+x+px-320,240*clipW+y+py-240,right?u1:u0,bottom?v1:v0,r,g,b,a,clipZ,clipW);
  }
 }
 function drop(key){
  const entry=gpu.get(key);
  if(entry){gl.deleteTexture(entry.texture);gpu.delete(key);}
  photoAtlases.delete(key);
 }
 return {
  snapshotScenePreview,
  requestScenePreview(){scenePreviewRequested=true;},
  resetScenePreview(){
   scenePreviewRequested=false;scenePreviewValid=false;
   // A retry reuses bestshot.anm but starts the photo counter at slot 0.
   // Layer 29 draws the slot before the new shutter callback fills it.
   for(const key of photoAtlases.keys())drop(key);
  },
  drop,
  draw(heap,ptr,count,textures,ensureTexture,stageBackground){
   used=0;batches.length=0;active=null;drawCalls=0;transitionMode=0;shakeX=shakeY=0;let logicalShakeX=0,logicalShakeY=0,nativeBackground=false;for(let k=0;k<count;k++)if(heap[ptr+k*16]===-427){nativeBackground=true;break;}const inStage=!!stageBackground||nativeBackground;if(nativeBackground&&stageBackground)stageBackground.nativeDrawCommands=true;let hasCapture=false,secondary=null,uvState=null,spatialState=null,annulusState=null,needsPhotoSource=false,photoSourceQueued=false,scenePreviewQueued=false,worldPhase=0;
   function advanceWorld(target){if(!inStage)return;while(worldPhase<target){const source=worldTargets[worldPhase%2];++worldPhase;active=null;batch(source.texture,0,true,1,1,640,480,null,false,null,true,true);active.worldCopy=worldPhase;const scale=worldPhase===3?rasterScale:1,dx=nativeShakeRound(logicalShakeX)/scale,dy=nativeShakeRound(logicalShakeY)/scale;rect(116+dx,4+dy,408,472,0,116/640,476/480,524/640,4/480,1,1,1,1);active=null;}}
   function queueScenePreview(){
    if(!inStage||!scenePreviewRequested||scenePreviewQueued)return;
    active=null;batches.push({scenePreview:true});scenePreviewQueued=true;
   }
   // Allocate the blank atlas before collecting this frame's photo sprites.
   // The capture itself stays at its ordered callback position below.
   for(let k=0;k<count;k++){const p=ptr+k*16;if(heap[p]===-426){const atlas=photoAtlas(heap[p+2],heap[p+12],heap[p+13]);if(atlas.serial!==heap[p+1])needsPhotoSource=true;}}
   if(inStage&&!nativeBackground){const t=upload(-999,stageBackground,true);batch(t.texture,0,false);rect(128,16,384,448,0,0,0,1,1,1,1,1,1);}
   for(let k=0;k<count;k++){const p=ptr+k*16,key=heap[p];let x=heap[p+5],y=heap[p+6],w=heap[p+7],h=heap[p+8],rot=heap[p+9];let alpha=heap[p+10],r=heap[p+11],g=heap[p+12],b=heap[p+13];if(inStage&&heap[p+15]>=20)advanceWorld(3);if(scenePreviewRequested&&heap[p+15]>=24)queueScenePreview();if(needsPhotoSource&&!photoSourceQueued&&heap[p+15]>=24){active=null;batches.push({photoSource:true});photoSourceQueued=true;}if(!Number.isFinite(x+y+w+h+rot))continue;
    if(key===-431){annulusState=[heap[p+1],heap[p+2]];continue;}
    if(key===-429){logicalShakeX=heap[p+1];logicalShakeY=heap[p+2];continue;}
    if(key===-430){const priority=heap[p+1];advanceWorld(priority<15?0:priority<25?1:priority<42?2:3);continue;}
    if(key===-428){transitionMode=heap[p+1]|0;active=null;secondary=uvState=spatialState=null;batches.push({screenTransition:transitionMode});continue;}
    if(key===-423){secondary=[heap[p+1],heap[p+2],heap[p+3],heap[p+4],heap[p+5]];continue;}
    if(key===-424){uvState=heap.slice(p+1,p+10);continue;}
    if(key===-425){spatialState=heap.slice(p+1,p+9);continue;}
    if(key===-426){active=null;batches.push({photo:heap.slice(p+1,p+14)});continue;}
    if(key===-427){const base=(heap[p+1]+heap[p+2]*65536)/4,triangles=heap[p+3]|0,passFlags=heap[p+4]|0,fog=heap.slice(p+5,p+10);active=null;if(passFlags&1)batches.push({clearBackground:passFlags&4?[0,0,0]:fog.slice(2)});
     // STD priority 3, world layer 0 priority 5, then global 31/32 and
     // STD 8..11 at priority 6 all retain the same color/depth attachment.
     for(let i=0;i<triangles;){const q=base+i*31,rawPacked=heap[q],packed=Math.abs(rawPacked),alias=packed%8000,flags=Math.floor(packed/8000),texture=alias===7999?-1:alias>=7000?alias:Math.floor((alias-1)/64)*1000+(alias-1)%64,image=texture===-1?white:textures.get(texture);let end=i+1;while(end<triangles&&heap[base+end*31]===rawPacked)end++;if(!image){ensureTexture(texture);i=end;continue;}const t=upload(texture,image);batch(t.texture,flags&15,true,(flags>>6)&3,(flags>>8)&3,t.width,t.height,flags&1024?null:!(flags&16),!!(passFlags&2),flags&32?null:fog,false,rawPacked<0);
      for(let j=i;j<end;j++)for(let k=0;k<3;k++){const v=base+j*31+1+k*10,w=heap[v+3];vertex(320*w+192*heap[v],240*w-224*heap[v+1],heap[v+4],heap[v+5],heap[v+6],heap[v+7],heap[v+8],heap[v+9],heap[v+2],w);}i=end;
     }active=null;continue;
    }
    const color=secondary,uv=uvState,spatial=spatialState;secondary=null;uvState=null;spatialState=null;if(color?.[0]===1||spatial&&color){[r,g,b,alpha]=color.slice(1);}
    if(key===-800){hasCapture=true;active=null;batches.push({capture:true});for(const [dx,dy,red,green,blue]of [[0,0,126,64,64],[-3,0,64,64,126],[3,0,64,64,126],[0,3,64,64,126]]){batch(captureTexture,0,true);rect(x+dx,y+dy,w,h,0,0,0,1,1,red/255,green/255,blue/255,alpha*128/255);}active=null;continue;}
    if(key<=-10000000){const texture=-key-10000000,image=textures.get(texture);if(!image){ensureTexture(texture);continue;}const t=upload(texture,image);batch(t.texture,(heap[p+14]|0)&15,true,1,1,t.width,t.height,null,false,null,false,!!((heap[p+14]|0)&16));for(let j=0;j<3;j++){const q=p+1+j*4;vertex(heap[q],heap[q+1],heap[q+2],heap[q+3]/t.height,1,1,1,heap[p+13]);}continue;}
    if(key<=-1000000){const packed=-key-1000000,n=annulusState?.[1]??packed%100,texture=annulusState?.[0]??Math.floor(packed/100),image=textures.get(texture);annulusState=null;if(!image||n<2)continue;const t=upload(texture,image),sweep=heap[p+14],outer=w+h/2,inner=w-h/2,u0=heap[p+1]*t.coordinateScale/t.width+(uv?.[0]??0),u1=(heap[p+1]+heap[p+3])*t.coordinateScale/t.width+(uv?.[0]??0),vOffset=uv?.[1]??0,repeats=uv?.[7]??1;batch(t.texture,uv?.[6]??0,true,uv?.[4]??0,uv?.[5]??0,t.width,t.height,null,false,null,false,!!uv?.[8]);
     for(let j=0;j<n-1;j++){const a=rot+sweep*j/(n-1),z=rot+sweep*(j+1)/(n-1),ca=Math.cos(a),sa=Math.sin(a),cz=Math.cos(z),sz=Math.sin(z),v0=vOffset+repeats*j/(n-1),v1=vOffset+repeats*(j+1)/(n-1);for(const [cx,cy,rad,u,v]of [[ca,sa,outer,u0,v0],[ca,sa,inner,u1,v0],[cz,sz,outer,u0,v1],[ca,sa,inner,u1,v0],[cz,sz,inner,u1,v1],[cz,sz,outer,u0,v1]]){const c=color&&rad===inner?color.slice(1):[r,g,b,alpha];vertex(x+cx*rad,y+cy*rad,u,v,...c);}}continue;
    }
    if(key===-606){const flags=heap[p+1]|0,ax=flags&3,ay=flags>>2&3;batch(upload(-1,white).texture,flags>>4,false);rect(x+(ax===0?-w/2:ax===2?-w:0),y+(ay===0?-h/2:ay===2?-h:0),w,h,rot,0,0,1,1,r,g,b,alpha,heap[p+2],heap[p+3],heap[p+4],heap[p+14],x,y);continue;}
    if(key===-604||key===-605||key===-611){const packed=heap[p+1]|0,n=packed%8192,blend=Math.floor(packed/8192);if(n<3||n>4096||w<=0)continue;// 0047e640 sets D3DRS_ALPHAFUNC=ALWAYS for the filled fan.
     // Inverse-color blend uses RGB even when the fan center has alpha zero.
     batch(upload(-1,white).texture,blend,inStage&&heap[p+15]<24,1,1,1,1,null,false,null,key===-604);const inner=key===-611?Math.max(0,w-h/2):w-.5,outer=key===-611?w+h/2:w+.5;
     for(let j=0;j<n;j++){const a=rot+j*Math.PI*2/n,z=rot+(j+1)*Math.PI*2/n,ca=Math.cos(a),sa=Math.sin(a),cz=Math.cos(z),sz=Math.sin(z);
      if(key===-604){vertex(x,y,0,0,r,g,b,alpha);vertex(x+ca*w,y+sa*w,0,0,heap[p+2],heap[p+3],heap[p+4],h);vertex(x+cz*w,y+sz*w,0,0,heap[p+2],heap[p+3],heap[p+4],h);}
      else{vertex(x+ca*inner,y+sa*inner,0,0,r,g,b,alpha);vertex(x+ca*outer,y+sa*outer,0,0,r,g,b,alpha);vertex(x+cz*outer,y+sz*outer,0,0,r,g,b,alpha);vertex(x+ca*inner,y+sa*inner,0,0,r,g,b,alpha);vertex(x+cz*outer,y+sz*outer,0,0,r,g,b,alpha);vertex(x+cz*inner,y+sz*inner,0,0,r,g,b,alpha);}}
     continue;
    }
    // 0047aae0 leaves screenswitch script11 resolution0 in physical pixels;
    // the other transition strips use resolution1 game coordinates.
    if(transitionMode===2){x/=rasterScale;y/=rasterScale;w/=rasterScale;h/=rasterScale;}
    // MSG portraits share enemy/player texture banks with battle sprites.
    // Native layers24..30 and UI35..41 use the fullscreen camera; only
    // their world-layer instances belong inside the playfield scissor.
    // 004834a7 sets ZFUNC=ALWAYS before layer20; 00483547/00483687
    // retain it for the later UI cameras. Mode8 effects must not test against STD depth.
    if(w===0||h===0||alpha<=0)continue;const image=photoAtlases.get(key)?.canvas??textures.get(key);if(!image){ensureTexture(key);continue;}if(key>=70000){textures.delete(key);textures.set(key,image);}const t=upload(key,image),defaultWrap=key>=70000?1:0;batch(t.texture,heap[p+14]|0,inStage&&heap[p+15]<24&&((key>=9000&&key<14000)||(key>=15000&&key<16000)),uv?.[4]??defaultWrap,uv?.[5]??defaultWrap,t.width,t.height,spatial?!!spatial[6]:null,!!spatial&&heap[p+15]>=20,null,false,!!uv?.[8]);
    const u0=heap[p+1]*t.coordinateScale/t.width+(uv?.[0]??0),v0=heap[p+2]*t.coordinateScale/t.height+(uv?.[1]??0),u1=u0+heap[p+3]*t.coordinateScale/t.width*(uv?.[2]??1),v1=v0+heap[p+4]*t.coordinateScale/t.height*(uv?.[3]??1);
    if(spatial)spatialRect(x,y,w,h,rot,u0,v0,u1,v1,r,g,b,alpha,spatial);else rect(x,y,w,h,rot,u0,v0,u1,v1,r,g,b,alpha,...(color?.[0]>=2?[...color.slice(1),x+w/2,y+h/2,color[0]]:[]));
   }
   advanceWorld(3);
   // A world-only frame has no layer 24 command. Consume the request here
   // so a later frame cannot replace the image requested on this tick.
   queueScenePreview();
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.activeTexture(gl.TEXTURE0);gl.viewport(0,0,canvas.width,canvas.height);gl.disable(gl.SCISSOR_TEST);gl.depthMask(true);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);if(inStage){gl.bindFramebuffer(gl.FRAMEBUFFER,worldTargets[0].framebuffer);gl.viewport(0,0,640,480);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);}let lowWorld=inStage;gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,used),gl.DYNAMIC_DRAW);
   for(const b of batches){if(b.worldCopy){lowWorld=b.worldCopy<3;gl.bindFramebuffer(gl.FRAMEBUFFER,lowWorld?worldTargets[b.worldCopy%2].framebuffer:null);gl.viewport(0,0,lowWorld?640:canvas.width,lowWorld?480:canvas.height);gl.disable(gl.SCISSOR_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);}if(b.scenePreview){gl.bindTexture(gl.TEXTURE_2D,scenePreviewTexture);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,256,32,768,896);scenePreviewValid=true;scenePreviewRequested=false;continue;}if(b.screenTransition!==undefined){screenTransition.event(b.screenTransition);continue;}if(b.clearBackground){gl.enable(gl.SCISSOR_TEST);gl.scissor(...(lowWorld?[116,4,408,472]:[128*rasterScale,16*rasterScale,384*rasterScale,448*rasterScale]));gl.depthMask(true);gl.clearColor(...b.clearBackground,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);continue;}if(b.photoSource){photoSourceContext.drawImage(canvas,0,0);continue;}if(b.photo){capturePhoto(b.photo);continue;}if(b.capture){if(!captured){pauseContext.drawImage(canvas,128*rasterScale,16*rasterScale,384*rasterScale,448*rasterScale,0,0,192,224);gl.bindTexture(gl.TEXTURE_2D,captureTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pauseCanvas);captured=true;}continue;}gl.bindTexture(gl.TEXTURE_2D,b.texture);const wrap=[gl.REPEAT,gl.CLAMP_TO_EDGE,gl.MIRRORED_REPEAT];gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,b.manualWrap?gl.CLAMP_TO_EDGE:wrap[b.wrapU]);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,b.manualWrap?gl.CLAMP_TO_EDGE:wrap[b.wrapV]);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,b.pointFilter?gl.NEAREST:gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,b.pointFilter?gl.NEAREST:gl.LINEAR);gl.uniform1f(pointFilterLoc,b.pointFilter?1:0);gl.uniform1f(manualWrapLoc,b.manualWrap?1:0);gl.uniform4f(wrapParamsLoc,b.wrapU,b.wrapV,b.width,b.height);if(b.worldCopy)gl.disable(gl.BLEND);else{gl.enable(gl.BLEND);applyBlend(b.transitionMode===2?0:b.blend);}screenTransition.apply(b.transitionMode);gl.uniform1f(transitionCompositeLoc,b.transitionMode===2?1:0);if(b.depthWrite===null){gl.disable(gl.DEPTH_TEST);gl.depthMask(false);}else{gl.enable(gl.DEPTH_TEST);gl.depthFunc(b.depthAlways?gl.ALWAYS:gl.LEQUAL);gl.depthMask(b.depthWrite);}gl.uniform1f(fogEnabledLoc,b.fog?1:0);gl.uniform2f(fogRangeLoc,b.fog?.[0]??0,b.fog?.[1]??1);gl.uniform3f(fogColorLoc,b.fog?.[2]??0,b.fog?.[3]??0,b.fog?.[4]??0);gl.uniform1f(alphaTestLoc,b.alphaAlways||b.blend===3?0:1);if(b.clip){gl.enable(gl.SCISSOR_TEST);gl.scissor(...(lowWorld?[116,4,408,472]:[128*rasterScale,16*rasterScale,384*rasterScale,448*rasterScale]));}else gl.disable(gl.SCISSOR_TEST);gl.drawArrays(gl.TRIANGLES,b.start,b.count);drawCalls++;}gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,canvas.width,canvas.height);if(!hasCapture)captured=false;gl.disable(gl.SCISSOR_TEST);return drawCalls;
  }
 };
}
