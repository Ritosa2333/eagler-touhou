// 00482d10 right-aligns in text.anm sprite9 (640x40), using strlen of
// the original Shift-JIS bytes and font table 004c4a74[0] = 17.
// 0046c3f0 adds two pixels, stamps eight outline offsets, then TextOut(x,2).
export function drawSpellName(ctx,descriptor){
 const {text,byteLength,width}=descriptor;
 if(!Number.isInteger(byteLength)||byteLength<0)throw Error('Missing original spell-name byte length');
 const x=Math.trunc(width-Math.floor(33*byteLength/2))+2;
 ctx.font='32px "MS Gothic", "ＭＳ ゴシック", monospace';ctx.textBaseline='top';
 ctx.fillStyle='black';for(const [dx,dy]of [[1,1],[-1,1],[1,3],[-1,3],[2,2],[-2,2],[0,0],[0,4]])ctx.fillText(text,x+dx,dy);
 ctx.fillStyle='white';ctx.fillText(text,x,2);
}
