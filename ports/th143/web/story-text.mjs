// 00482c20 -> 0046c3f0, font0/1 normal and font2 ruby, VM bit800:
// transparent atlas, no outline, source colors000000 and303030.
export function drawStoryText(ctx,d){
 ctx.font=`${d.ruby?'700 15':'400 32'}px "MS Gothic", "ＭＳ ゴシック", monospace`;ctx.textBaseline='top';ctx.fillStyle=d.ruby?'#303030':'black';
 if(d.ruby&&d.spacing){let x=d.x*2;for(const ch of d.text){ctx.fillText(ch,x,2);x+=d.spacing*2;}}
 else ctx.fillText(d.text,(d.x||0)*2+2,2);
}
