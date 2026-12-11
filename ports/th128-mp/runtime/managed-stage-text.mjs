import {messageTextLayout} from '../../th128/site/runtime/draw.mjs';
import {decodeText,loadSharedFonts,textFont} from '../../th128/site/runtime/shared-text.mjs';

export function stageTextRequests({message,spell}={}){
  const out=messageTextLayout(message,'zh',{nativeRasters:true}).map(line=>({...line,kind:line.rasterKind}));
  if(spell?.pose&&spell.title?.length){
    const {x,y,sx,sy,color}=spell.pose,alpha=(color>>>24)/255;
    const rawHex=spell.title.map(n=>n.toString(16).padStart(2,'0')).join('');
    if(alpha)out.push({kind:'spell',text:decodeText(spell.title,'gbk'),font:18,rawHex,x,y,sx,sy,alpha,outlineAlpha:alpha,align:'right'});
  }
  return out;
}

export function createManagedStageText({canvas,signal}){
  const context=canvas.getContext('2d');if(!context)throw Error('Original TH128 text canvas unavailable');
  let ready=false;
  function hide(){canvas.hidden=true;delete canvas.dataset.messageLines;}
  function close(){ready=false;hide();}
  signal.addEventListener('abort',close,{once:true});hide();
  async function prepare(){
    await loadSharedFonts({signal});
    ready=true;
  }
  function paint(state){
    const rows=stageTextRequests(state);if(!rows.length){hide();return;}
    if(!ready)throw Error('Original TH128 text was not prepared');
    context.resetTransform();context.clearRect(0,0,canvas.width,canvas.height);
    context.setTransform(canvas.width/640,0,0,canvas.height/480,0,0);context.imageSmoothingEnabled=false;
    let dialogue=0;
    try{for(const row of rows){
      context.save();
      try{
        if(row.kind==='spell'){
          context.beginPath();context.rect(128,16,384,448);context.clip();
        }else dialogue++;
        context.translate(row.x,row.y);context.scale(row.sx,row.sy);
        context.font=textFont('zh',row.font);context.textBaseline='top';context.textAlign=row.align;
        context.lineJoin='round';context.lineWidth=3;context.strokeStyle='#101018';context.fillStyle='#fff';
        if(row.outlineAlpha>0){context.globalAlpha=row.outlineAlpha;context.strokeText(row.text,0,0);}
        if(row.alpha>0){context.globalAlpha=row.alpha;context.fillText(row.text,0,0);}
      }finally{context.restore();}
    }}
    finally{context.resetTransform();}
    canvas.hidden=false;canvas.dataset.messageLines=String(dialogue);
  }
  return Object.freeze({prepare,paint,hide,close});
}
