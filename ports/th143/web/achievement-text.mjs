// 00467ed0 -> 00482c20 mode9: two GDI targets share one 512x54 image.
export function drawAchievement(ctx,descriptor){
 ctx.font='22px "MS Gothic", "ＭＳ ゴシック", monospace';ctx.textBaseline='top';
 for(const [line,text]of [`『${descriptor.text}』`,'の異名を手に入れた'].entries()){
  const bytes=Array.from(text).reduce((n,ch)=>{const cp=ch.codePointAt(0);return n+(cp<128||(cp>=0xff61&&cp<=0xff9f)?1:2);},0),x=256-Math.floor(23*bytes/4)+2,y=line*28;
  ctx.fillStyle='black';for(const [dx,dy]of [[1,1],[-1,1],[1,3],[-1,3],[2,2],[-2,2],[0,0],[0,4]])ctx.fillText(text,x+dx,y+dy);
  ctx.fillStyle='#c0c080';ctx.fillText(text,x,y+2);
 }
}
