// Native positions identify the upper-left of the old 4x4 marker. Keep its
// center on the actual player position; the artwork is presentation only.
export function drawHitPoint(context,x,y){
 if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0)return;
 const cx=Math.round(x)+2,cy=Math.round(y)+2;
 context.save();
 context.fillStyle='#161021';context.beginPath();context.arc(cx,cy,5.5,0,Math.PI*2);context.fill();
 context.fillStyle='#fff';context.beginPath();context.arc(cx,cy,4.5,0,Math.PI*2);context.fill();
 context.fillStyle='#f04d85';context.beginPath();context.arc(cx,cy,3.1,0,Math.PI*2);context.fill();
 context.fillStyle='#fff';context.beginPath();context.arc(cx,cy,1.35,0,Math.PI*2);context.fill();
 context.restore();
}
export function showHitPoint({playing,focus,focusEnabled=true,focusPoint=true,always=false,mode=0}){
 if(mode)return !!playing&&(mode===3||mode===2&&!!focus);
 return !!playing&&(!!always||focusEnabled!==false&&focusPoint!==false&&!!focus);
}

// Use the same 512-frame cycle as fireball_add, centered in the 32px gutter.
export function drawLogicFrame(ctx,frame){
 if(frame<0)return;
 const phase=frame%512;
 const digits=String(phase).padStart(3,'0');
 ctx.save();
 ctx.font='16px TH03Runtime';
 ctx.textAlign='center';
 // Hearts occupy rows 16..31 of the native 640x400 HUD.
 ctx.textBaseline='middle';
 ctx.lineWidth=2;
 ctx.strokeStyle='#000';
 ctx.fillStyle=phase<256?'#80ffff':'#ffcc55';
 ctx.strokeText(digits,320,24);
 ctx.fillText(digits,320,24);
 ctx.restore();
}

// Browser presentation follows PODD.CFG; the simulation always stays 640x400.
export function applyPresentation(canvas,flags){
 const ratio=flags&128?'1.333333333':'1.6';
 if(canvas.style.getPropertyValue('--game-ratio')===ratio)return;
 canvas.style.setProperty('--game-ratio',ratio);
 Object.assign(canvas.style,{position:'absolute',inset:'0',margin:'auto',objectFit:'fill',
  width:'min(100%,calc(100vh * var(--game-ratio)))',height:'min(100%,calc(100vw / var(--game-ratio)))'});
}
