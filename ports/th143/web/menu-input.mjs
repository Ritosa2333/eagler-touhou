// EXE 00407210: counters increment once per input tick, repeat at 0x1a,
// then subtract 8. Menus combine that repeat mask with the rising-edge mask
// (0045fd7d / 00465292). Never use the OS key-repeat frequency.
const directions=[1,2,16,32];
export class MenuDirectionRepeat {
 constructor(){this.ages=new Uint8Array(4);}
 reset(){this.ages.fill(0);}
 step(held,pressed=0){
  let result=pressed;
  for(let i=0;i<directions.length;i++){
   const bit=directions[i];
   // A fresh tap can occur between two ticks without an observed release.
   if(pressed&bit)this.ages[i]=0;
   if(!(held&bit)){this.ages[i]=0;continue;}
   const age=++this.ages[i];
   if(age===1||age>=26)result|=bit;
   if(age>=26)this.ages[i]-=8;
  }
  return result;
 }
}
