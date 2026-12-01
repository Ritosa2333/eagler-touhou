// 在连续播放的真实状态上采样；菜单、对话、幽灵席位和开场入场不计入站位统计。
export function installDiversityProbe(){
  const core=globalThis.__thkkdRuntime.core,buffer=new DataView(new ArrayBuffer(8));
  const real=(seat,offset)=>{buffer.setUint32(0,core._thkkd_mp_word(seat,offset),true);buffer.setUint32(4,core._thkkd_mp_word(seat,offset+4),true);return buffer.getFloat64(0,true);};
  const pairs=new Map();
  globalThis.__aiDiversity={
    sample(frame,inputs){
      if(frame<600||core._thkkd_word(0xa73060))return;
      for(let a=0;a<inputs.length;a++)for(let b=a+1;b<inputs.length;b++){
        if(core._thkkd_mp_info(a,1)||core._thkkd_mp_info(b,1))continue;
        const key=`${a}-${b}`;let row=pairs.get(key);if(!row){row={seats:[a+1,b+1],frames:0,distanceSum:0,overlap16:0,close32:0,differentInputs:0,differentMovement:0};pairs.set(key,row);}
        const distance=Math.hypot(real(a,0x90)-real(b,0x90),real(a,0x98)-real(b,0x98));
        const buttons=input=>typeof input==='number'?input:input.buttons;
        row.frames++;row.distanceSum+=distance;row.overlap16+=+(distance<16);row.close32+=+(distance<32);
        row.differentInputs+=+(buttons(inputs[a])!==buttons(inputs[b]));row.differentMovement+=+((buttons(inputs[a])&79)!==(buttons(inputs[b])&79));
      }
    },
    report(){return [...pairs.values()].map(row=>({...row,meanDistance:row.distanceSum/row.frames,overlapRate:row.overlap16/row.frames,closeRate:row.close32/row.frames}));}
  };
}
