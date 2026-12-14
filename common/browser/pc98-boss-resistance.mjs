// The original native collision hooks retain a per-attack remainder. A fixed
// denominator keeps that remainder valid when a player becomes a ghost or is rescued.
export function installBossResistance(exe,s,patch){
  const header=exe[8]*16+exe[9]*4096,base=header+s.segment(patch)*16+s.scale;
  if(!s.expected.every((value,index)=>exe[base+index]===value))throw Error('Boss 伤害缩放原程序不匹配');
  exe[base+s.numerator]=5;
  exe.set(s.denominator,base+s.divisor);
}
export function updateBossResistance(heap,profile,mailbox,patch,players,mark=()=>{}){
  const {code,offline:mask,out:slots}=profile.slots(mailbox,patch);
  const offline=heap[mask];
  let alive=0;
  for(let seat=0;seat<players;seat++){
    const out=heap[slots[seat]];
    if(!out&&!(offline&(1<<seat)))alive++;
  }
  const multiplier=alive>=3?2:alive===2?3:5,at=code+profile.scale+profile.numerator;
  if(heap[at]!==multiplier){mark(at,1);heap[at]=multiplier;}
}
