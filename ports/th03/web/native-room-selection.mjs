import {TH03_TICK_MS} from './native-frame-clock.mjs';

const RANDOM=-1, SQUEEZE=10, REVEAL=24, HOLD=Math.ceil(1000/TH03_TICK_MS);
const confirm=16|32|512;

// Mix the shared seed with the confirmed tick, without advancing the game's RNG.
function drawIndex(seed,frame,seat,count){
 let x=(seed+Math.imul(frame,0x9e3779b9)+seat)>>>0;
 x=Math.imul(x^(x>>>16),0x85ebca6b);
 x=Math.imul(x^(x>>>13),0xc2b2ae35);
 return ((x^(x>>>16))>>>0)%count;
}

function moveRow(row,pressed){
 return (row+11+Number(!!(pressed&2))-Number(!!(pressed&1)))%10-1;
}

export function createRoomSelection(engine,seed,gaps){
 // A new selection resets the cursors, not the two room-local bags.
 const bags=[[],[]];
 function draw(seat,frame,i){
  if(seat.row!==RANDOM)return seat.row;
  if(seat.pure)return drawIndex(seed,frame,i,9);
  const bag=bags[i];
  if(!bag.length)for(let id=0;id<9;id++)bag.push(id);
  return bag.splice(drawIndex(seed,frame,i,bag.length),1)[0];
 }
 let seats,elapsed,random;
 function resolvePalettes(){
  const [a,b]=seats;
  if(a.result===b.result&&a.alternate===b.alternate)b.alternate=!a.alternate;
 }
 function reset(){
  seats=[0,1].map(()=>({row:0,locked:false,alternate:false,previous:0}));
  elapsed=-1;
  random=false;
 }
 reset();
 return {
  reset,
  get seats(){return seats;},
  get elapsed(){return elapsed;},
  step(inputs,frame){
   if(elapsed<0){
    for(const [i,seat] of seats.entries()){
     if(seat.locked)continue;
     const pressed=inputs[i]&~seat.previous;
     seat.previous=inputs[i];
     seat.row=moveRow(seat.row,pressed);
     seat.locked=!!(pressed&confirm);
     seat.alternate=!!(pressed&16);
     seat.pure=seat.row===RANDOM&&seat.alternate;
    }
    if(seats.every(s=>s.locked)){
     random=seats.some(s=>s.row===RANDOM);
     seats.forEach((s,i)=>s.result=draw(s,frame,i));
     resolvePalettes();
     elapsed=0;
    }
   }else elapsed++;
   this.present(elapsed>=(random?REVEAL+HOLD:1));
  },
  // Older relays accept only the original 13 bits. An unlocked cursor
  // never uses the alternate palette, so reserve that combination for
  // Random: 0 hovering, 1 locked with Z, 2 locked with X.
  spectatorSnapshot(){
   if(elapsed>=SQUEEZE)return this.snapshot(true)&0xfff;
   return seats.reduce((bits,s,i)=>{
    if(s.row===RANDOM){
     const mark=s.locked?(s.pure?2:1):0;
     return bits|(1024<<i)|(mark<<(4*i));
    }
    return bits|(s.row<<(4*i))|(s.locked<<(8+i))|(s.alternate<<(10+i));
   },0);
  },
  // Also accept the extended snapshots sent by previous TH03 builds.
  snapshot(native=false){
   return seats.reduce((bits,s,i)=>bits | ((s.result??Math.max(0,s.row))<<(4*i)) |
    (s.locked<<(8+i)) | ((!native&&s.row===RANDOM?s.pure:s.alternate)<<(10+i)) | ((s.row===RANDOM)<<(13+i)),0);
  },
  preview(bits,advance=false){
   const resolved=(bits&0x300)===0x300;
   if(!advance){
    const reveal=resolved&&seats.some(s=>s.mark);
    seats.forEach((s,i)=>{
     const id=(bits>>(4*i))&15;
     const locked=!!(bits&(256<<i)),alternate=!!(bits&(1024<<i));
     const mark=!locked&&alternate&&id<=2;
     const extended=!!(bits&(8192<<i));
     const rolling=resolved&&s.mark;
     s.row=mark||extended||rolling?RANDOM:id;
     s.locked=mark?id!==0:locked;
     s.alternate=mark?id===2:alternate;
     s.pure=rolling?s.pure:s.row===RANDOM&&s.alternate;
     s.mark=mark;
     s.result=resolved?id:undefined;
    });
    if(resolved)resolvePalettes();
    elapsed=reveal?SQUEEZE:seats.every(s=>s.locked)?0:-1;
   }else if(elapsed>=0){
    // A late result must not reveal a placeholder portrait.
    elapsed=resolved?elapsed+1:Math.min(SQUEEZE-1,elapsed+1);
   }
   if(bits&4096)elapsed=REVEAL+HOLD;
   this.present(!!(bits&4096));
  },
  present(done){
   for(const [i,s] of seats.entries()){
    const id=s.result??s.row;
    const open=s.row===RANDOM?Math.max(0,Math.min(1,(elapsed-SQUEEZE)/(REVEAL-SQUEEZE))):1;
    const progress=open*open*(3-2*open);
    const gap=gaps[id+1];
    const offset=Math.round(gap*progress+12*Math.sin(Math.PI*progress));
    const y=108+Math.round(20*(id+1)*progress);
    s.open=open;
    engine._th03_classic_selection(i,Math.max(0,id),s.locked,s.alternate,open<1,
     i?368+offset:240-offset,y,done);
   }
  }
 };
}

const texts={
 'zh-CN':['随机','博丽灵梦','魅魔','雾雨魔理沙','爱莲','小兔姬','卡娜·安娜贝拉尔','朝仓理香子','北白河千百合','冈崎梦美','速度','威力','蓄力'],
 'zh-TW':['隨機','博麗靈夢','魅魔','霧雨魔理沙','愛蓮','小兔姬','卡娜·安娜貝拉爾','朝倉理香子','北白河千百合','岡崎夢美','速度','威力','蓄力'],
 ja:['ランダム','博麗 靈夢','魅魔','霧雨 魔理沙','エレン','小兎姫','カナ・アナベラル','朝倉 理香子','北白河 ちゆり','岡崎 夢美','速度','威力','溜め'],
 en:['Random','Reimu Hakurei','Mima','Marisa Kirisame','Ellen','Kotohime','Kana Anaberal','Rikako Asakura','Chiyuri Kitashirakawa','Yumemi Okazaki','Speed','Power','Charge']
};

// Unifont has a 16px grid. Sample its cell centres so browser text
// antialiasing doesn't blend one-pixel strokes into the moving background.
function roomText(width,height,font,color,paint){
 const scale=3;
 const layer=new OffscreenCanvas(width*scale,height*scale);
 const ctx=layer.getContext('2d');
 ctx.scale(scale,scale);
 ctx.font=font;
 ctx.fillStyle=color;
 paint(ctx);
 const result=new OffscreenCanvas(width,height);
 const pixels=result.getContext('2d');
 pixels.imageSmoothingEnabled=false;
 pixels.drawImage(layer,0,0,width,height);
 return result;
}
export function prepareRoomSelection(engine,seed,locale){
 const roomFont='16px TH03Runtime';
 const fs=engine.FS,words=texts[locale];
const palette=fs.readFile('/content/YUME1.DAT/TLSL.RGB');
function portrait(file,variant=0,colors=palette){
 const data=fs.readFile('/content/YUME1.DAT/'+file);
 const img=new OffscreenCanvas(192,192),c=img.getContext('2d'),pixels=c.createImageData(192,192);
 for(let y=0;y<192;y++)for(let x=0;x<192;x++){
  const at=16+variant*23040+24*(191-y)+(x>>3),mask=128>>(x%8);

  let color=0;
  for(let i=0;i<4;i++)if(data[at+4608*(i+1)]&mask)color|=1<<i;
  if(!(data[at]&mask)&&!color)continue;
  const j=color*3;
  pixels.data.set([colors[j]*17,colors[j+1]*17,colors[j+2]*17,255],4*(192*y+x));
 }
 c.putImageData(pixels,0,0);return img;
}
// Swap only the two blue shades of the original question mark.
const redPalette=palette.slice();
for(const j of [9*3,10*3]){
 redPalette[j]=palette[j+2];
 redPalette[j+2]=palette[j];
}
const blueMark=portrait('99SL.CDG'),redMark=portrait('99SL.CDG',0,redPalette);

 const gaps=[];
 const labels=roomText(176,200,roomFont,'#fee',ctx=>{
  ctx.textAlign='center';
  for(let i=0;i<10;i++){
   ctx.fillText(words[i],88,14+i*20,172);
   gaps.push(Math.max(0,Math.ceil(ctx.measureText(words[i]).width/2)-46));
  }
 });
 const panel=roomText(56,48,roomFont,'#800',ctx=>{
  for(let i=0;i<3;i++)ctx.fillText(words[10+i],1,14+i*16);
 });
 const unknown=roomText(56,48,roomFont,'#800',ctx=>{
  for(let i=0;i<3;i++)ctx.fillText('?',23,14+i*16);
 });
 const state=createRoomSelection(engine,seed,gaps);
 // Compose the local cursor from already submitted inputs. Only the
 // confirmed seat can lock, choose a palette, or resolve Random.
 let localPreview,paintedRow;
 function previewLocal(index,pending,newFrame){
  const seat=state.seats[index];
  if(seat.locked||state.elapsed>=0){localPreview=paintedRow=undefined;return false;}
  let {row,previous}=seat;
  let pure=false;
  for(const input of pending){
   const pressed=input&~previous;
   row=moveRow(row,pressed);
   if(pressed&confirm){pure=row===RANDOM&&!!(pressed&16);break;}
   previous=input;
  }
  const changed=paintedRow!==row||pure!==!!localPreview?.pure;
  paintedRow=row;
  if(changed||(newFrame&&localPreview)){
   const gap=gaps[row+1];
   engine._th03_classic_preview_row(index,Math.max(row,0),index?368+gap:240-gap,128+20*row);
   localPreview=row===seat.row&&!pure?undefined:{index,row,pure,open:row===RANDOM?0:1};
  }
  return changed;
 }
 const pictures=new Map();
function drawQuestion(ctx,x,t,mark){
 if(t===0){ctx.drawImage(mark,x,96);return}
 const size=Math.round(96*(1+0.08*Math.sin(Math.PI*t)-t*t*t));
 if(size)ctx.drawImage(mark,x+96-size,192-size,size*2,size*2);
 // Four small glints converge on the question mark as it closes.
 const distance=Math.round(62*(1-t)+5),length=Math.round(5*Math.sin(Math.PI*t));
 ctx.fillStyle=mark===redMark?'#fbb':'#bbf';
 for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const cx=x+96+dx*distance,cy=192+dy*distance;
  ctx.fillRect(cx-length,cy,2*length+1,1);
  ctx.fillRect(cx,cy-length,1,2*length+1);
 }
}
function drawPortrait(ctx,x,seat,idx,open,alternate){

 ctx.save();ctx.translate(x+192*seat,96);ctx.scale(seat?-1:1,1);
 const key=idx*2+Number(alternate);
 if(!pictures.has(key))pictures.set(key,portrait(String(idx*2).padStart(2,'0')+'SL.CD2',Number(alternate)));
 const picture=pictures.get(key);
 if(open===1)ctx.drawImage(picture,0,0);
 else{
  // Reveal the original pixels from the centre, without stretching the art.
  const radius=Math.round(104*(1-(1-open)**2));
  for(let y=0;y<192;y+=4){
   const w=Math.min(96,Math.max(0,radius-((y/4)%2)*6));
   if(w)ctx.drawImage(picture,96-w,y,w*2,4,96-w,y,w*2,4);
  }
  if(radius<96){
   ctx.fillStyle='#bbf';
   const half=Math.round(62*Math.sin(Math.PI*open));
   for(const edge of [96-radius,95+radius])ctx.fillRect(edge,96-half,1,half*2);
  }
 }
 ctx.restore();
}

 function draw(ctx){
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(labels,232,116);
  for(const [s,confirmed] of state.seats.entries()){
   const seat=localPreview?.index===s?localPreview:confirmed;
   const x=s?416:32,idx=seat.result??seat.row,open=seat.open??1;
   const gap=gaps[idx+1];
   const mark=seat.pure?redMark:blueMark;
   if(seat.row===RANDOM){
    if(open===0)drawQuestion(ctx,x,Math.max(0,state.elapsed/SQUEEZE),mark);
    else if(open<1)drawPortrait(ctx,x,s,idx,open,seat.alternate);
    const t=(state.elapsed-REVEAL)*TH03_TICK_MS/260;
    if(t>=0&&t<1){
     const width=Math.round((14+gap)*(1-t));
     ctx.fillStyle=s?'#bbf':'#f66';
     for(const dir of [-1,1])ctx.fillRect(320+dir*Math.round((46+gap)*t)-(dir<0?width:0),153+idx*20,width,1);
    }
   }
   ctx.fillStyle='#fec';
   ctx.fillRect(x+7,311,56,48);
   ctx.drawImage(panel,x+7,311);
   if(idx<0||open<1){
    ctx.fillRect(x+63,311,56,48);
    ctx.drawImage(unknown,x+63,311);
    ctx.fillStyle='#000';ctx.fillRect(x+144,316,32,44);
    ctx.drawImage(mark,60,48,72,106,x+145,316,30,44);
   }
  }
  ctx.restore();
 }
 return {state,draw,previewLocal};
}
