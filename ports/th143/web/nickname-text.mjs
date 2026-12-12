// Nickname 00465890 sends all four rows through 00482e40, font mode 4,
// spacing 0, white foreground and black outline. 004c4a74[4] = 21;
// centering uses strlen of the original Shift-JIS bytes, not glyph metrics.
// 0046bf00 creates this font as CreateFont(+40, weight400, MS Gothic).
// Its native GDI metrics on the original machine are cell40/em40 (no
// internal leading). The optional installed-Meiryo branch instead uses
// CreateFont(+60) and crops six rows; that unmeasured branch is not emulated.
export function drawNicknameText(ctx,descriptor){
 const {text,byteLength,width}=descriptor;
 if(!Number.isInteger(byteLength)||byteLength<0)throw Error('Missing original Nickname byte length');
 const x=Math.trunc(width/2)-Math.floor(41*byteLength/4)+2;
 ctx.font='400 40px "MS Gothic", "ＭＳ ゴシック", monospace';
 ctx.textAlign='left';ctx.textBaseline='top';
 ctx.fontKerning='none';ctx.letterSpacing='0px';ctx.wordSpacing='0px';
 // 0046c3f0: eight opaque TextOut stamps, then foreground at (x,2).
 ctx.fillStyle='black';
 for(const [dx,dy]of [[1,1],[-1,1],[1,3],[-1,3],[2,2],[-2,2],[0,0],[0,4]])ctx.fillText(text,x+dx,dy);
 ctx.fillStyle='white';ctx.fillText(text,x,2);
}
