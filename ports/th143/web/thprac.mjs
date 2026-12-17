// Thin browser bridge: purple's Dear ImGui UI and patch state live in WASM.
// The renderer consumes ImDrawData; it never reads or patches process memory.
export function practiceRate({enabled,normal=60,slow=15,fast=480,debug=false},mode,screen,kind,held,loading){
 if(loading||screen!==11||kind)return 1;
 if(!enabled)return mode===2&&(held&2048)?8:1;
 if(debug&&(held&4096))return mode===2?9999/60:(fast>1200?9999:fast)/60;
 if(mode===2){if(held&2048)return (fast>1200?9999:fast)/60;if(held&64)return slow/60;}
 return normal/60;
}
function imguiRenderer(canvas,module){
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,preserveDrawingBuffer:true});if(!gl)throw Error('thprac requires WebGL2');
 const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
 const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,`#version 300 es
 in vec2 position;in vec2 uv;in vec4 color;uniform vec2 size;out vec2 texcoord;out vec4 tint;
 void main(){gl_Position=vec4(position/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);texcoord=uv;tint=color.bgra;}`));
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision mediump float;uniform sampler2D atlas;in vec2 texcoord;in vec4 tint;out vec4 result;
 void main(){result=tint*texture(atlas,texcoord);}`));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const vb=gl.createBuffer(),ib=gl.createBuffer(),texture=gl.createTexture();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);
 for(const [name,n,type,offset]of [['position',2,gl.FLOAT,0],['uv',2,gl.FLOAT,8],['color',4,gl.UNSIGNED_BYTE,16]]){const at=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,n,type,name==='color',20,offset);}
 const p=module._thprac_font()/4,[ptr,w,h]=module.HEAP32.subarray(p,p+3),data=module.HEAPU8.slice(ptr,ptr+w*h*4);
 // Both Latin and CJK are now rasterized inside WASM by purple's FreeType
 // backend using the launcher's shared font and the original font config.
 gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 const size=gl.getUniformLocation(program,'size');
 return ()=>{gl.viewport(0,0,canvas.width,canvas.height);gl.disable(gl.SCISSOR_TEST);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.uniform2f(size,canvas.width,canvas.height);gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.enable(gl.SCISSOR_TEST);
  const n=module._thprac_draw_count(),bp=module._thprac_draw_data()/4;for(let i=0;i<n;i++){const k=bp+i*11,ints=module.HEAP32,floats=module.HEAPF32;const [vp,vc,ip,ic,offset,base,length]=ints.subarray(k,k+7);gl.bufferData(gl.ARRAY_BUFFER,module.HEAPU8.subarray(vp+base*20,vp+vc*20),gl.STREAM_DRAW);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,module.HEAPU8.subarray(ip,ip+ic*4),gl.STREAM_DRAW);const x=Math.max(0,floats[k+7]),y=Math.max(0,floats[k+8]),r=Math.min(canvas.width,floats[k+9]),b=Math.min(canvas.height,floats[k+10]);if(r>x&&b>y){gl.scissor(x,canvas.height-b,r-x,b-y);gl.drawElements(gl.TRIANGLES,length,gl.UNSIGNED_INT,offset*4);}}
  gl.disable(gl.SCISSOR_TEST);
 };
}
export function attachThprac(module,game,{clearInput=()=>{},onError=()=>{},hosted=false,fontData}={}){
 if(!(fontData instanceof Uint8Array)||fontData.byteLength<4)throw Error('缺少启动器共享字体');
 const fontPtr=module._malloc(fontData.byteLength);
 try{module.HEAPU8.set(fontData,fontPtr);if(!module._thprac_set_font(fontPtr,fontData.byteLength))throw Error('练习字体初始化失败');}finally{module._free(fontPtr);}
 const canvas=document.createElement('canvas');canvas.id='thprac-overlay';canvas.tabIndex=0;canvas.setAttribute('aria-label','紫 thprac 练习菜单');canvas.width=game.width;canvas.height=game.height;game.after(canvas);
 module._thprac_enable(1);if(!module._thprac_enabled())throw Error('练习菜单初始化失败');const render=imguiRenderer(canvas,module);let last=0,previousDraws=0;
 const vk=code=>({Backspace:8,Tab:9,Enter:13,NumpadEnter:13,ShiftLeft:16,ShiftRight:16,ControlLeft:17,ControlRight:17,AltLeft:18,AltRight:18,Escape:27,Space:32,PageUp:33,PageDown:34,End:35,Home:36,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Insert:45,Delete:46}[code]??(/^F\d+$/.test(code)?111+Number(code.slice(1)):/^Key[A-Z]$/.test(code)?code.charCodeAt(3):/^Digit\d$/.test(code)?code.charCodeAt(5):0));
 const hotkey=code=>['Backspace','F1','F2','F3','F12'].includes(code);
 const inputTarget=e=>e.target instanceof Element&&!!e.target.closest('input,select,button,textarea');
 const keyboard=(e,down)=>{if(inputTarget(e))return;const key=vk(e.code);if(key)module._thprac_key(key,down?1:0);if(module._thprac_enabled()&&(hotkey(e.code)||module._thprac_capture())){if(down&&!e.ctrlKey&&!e.metaKey&&e.key.length===1)module._thprac_char(e.key.codePointAt(0));if(down&&(module._thprac_capture()||e.code==='F12'))clearInput();e.preventDefault();e.stopImmediatePropagation();}};
 if(!hosted){addEventListener('keydown',e=>keyboard(e,true),true);addEventListener('keyup',e=>keyboard(e,false),true);}addEventListener('blur',()=>module._thprac_blur());
 const point=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];};
 canvas.addEventListener('pointermove',e=>module._thprac_pointer(...point(e),-1));canvas.addEventListener('pointerdown',e=>{canvas.focus();clearInput();canvas.setPointerCapture(e.pointerId);module._thprac_pointer(...point(e),1);e.preventDefault();});
 for(const type of ['pointerup','pointercancel'])canvas.addEventListener(type,e=>{module._thprac_pointer(...point(e),0);e.preventDefault();});canvas.addEventListener('wheel',e=>{module._thprac_wheel(-Math.sign(e.deltaY));e.preventDefault();},{passive:false});
 return {key(code,down){let captured=false;keyboard({code,key:code.startsWith('Key')?code.slice(3).toLowerCase():'',target:null,preventDefault(){captured=true;},stopImmediatePropagation(){}},down);return captured;},
  mouse(m){const r=canvas.getBoundingClientRect();module._thprac_pointer((Number(m.x)*innerWidth-r.left)*canvas.width/r.width,(Number(m.y)*innerHeight-r.top)*canvas.height/r.height,m.type==='down'?1:m.type==='up'?0:-1);if(m.wheel)module._thprac_wheel(m.wheel);},
  rate(mode,screen,kind,held,loading){const p=module._thprac_speed()/4,[normal,slow,fast,debug]=module.HEAP32.subarray(p,p+4);return practiceRate({enabled:!!module._thprac_enabled(),normal,slow,fast,debug},mode,screen,kind,held,loading);},
  capture(){return !!module._thprac_capture();},
  frame(now){try{if(canvas.width!==game.width||canvas.height!==game.height){canvas.width=game.width;canvas.height=game.height;}module._thprac_frame(last?(now-last)/1000:1/60,canvas.width,canvas.height);last=now;const draws=module._thprac_draw_count();if(draws||previousDraws)render();previousDraws=draws;const windows=String(module._thprac_windows()),flags=String(module._thprac_flags());if(canvas.dataset.windows!==windows){canvas.style.pointerEvents=+windows?'auto':'none';canvas.dataset.windows=windows;}if(canvas.dataset.flags!==flags)canvas.dataset.flags=flags;if(canvas.dataset.drawCount!==String(draws))canvas.dataset.drawCount=String(draws);}catch(e){module._thprac_enable(0);onError(e);}},
 };
}
