const labels={
 ja:['再開','ラウンド降参','背水の陣'],
 en:['Resume','Forfeit Round','Forfeit Match'],
 'zh-CN':['继续','本局认输','背水阵'],
 'zh-TW':['繼續遊戲','放棄本回合','放棄整場對局'],
};
export function createVersusPause({restartVote=false}={}){
 let owner=null,choice=0,allowed=false,previous=[0,0];
 return {
  get state(){return {owner,choice,allowed};},
  capture(){return {owner,choice,allowed,previous:[...previous]};},
  restore(s){({owner,choice,allowed}=s);previous=[...s.previous];},
  advance(inputs,scene,canSurrender){
   const edges=inputs.map((value,i)=>(value&4095)&~previous[i]);previous=inputs.map(value=>value&4095);
   if(owner===null){if(scene===9){const seat=edges[0]&128?0:edges[1]&128?1:null;if(seat!==null){owner=seat;choice=0;allowed=!!canSurrender;return {paused:true};}}return {paused:false};}
   const value=inputs[owner]&4095,edge=edges[owner];let result=0;
   if(edge&128)result=1;
   else if(value&2048){const selected=value&3;if(selected>=1&&selected<=3&&(selected===1||allowed))result=selected;}
   else if(allowed&&(edge&1))choice=(choice+2)%3;
   else if(allowed&&(edge&2))choice=(choice+1)%3;
   else if(edge&(512|256))result=choice+1;
   if(result===3&&restartVote)return {paused:true,restartRequested:true,seat:owner};
   if(result){const seat=owner;owner=null;return {paused:false,resumed:true,seat,result};}
   return {paused:true};
  },
  draw(context,locale){
   if(owner===null)return;
   const left=16+owner*320;
   context.save();
   context.font='20px TH03Runtime';
   context.textAlign='center';
   context.textBaseline='middle';
   for(const [row,label] of labels[locale].entries()){
    const y=100+row*46,selected=row===choice;
    context.fillStyle=selected?'#fff':'#5555ff';
    context.fillRect(left,y,288,40);
    context.fillStyle=selected?'#000':'#fff';
    context.fillText(label,left+144,y+20);
   }
   context.restore();
  },
 };
}
