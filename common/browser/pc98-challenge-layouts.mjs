// Adapters resolve live resource slots. Validate every address before touching guest memory.
export function challengeStockLayout(heap, addresses){
  const valid=slot=>slot && [slot.lives,slot.bombs].every(at=>Number.isSafeInteger(at)&&at>=0&&at<heap.length);
  if(!(heap instanceof Uint8Array)||!Array.isArray(addresses)||addresses.length!==3||
     addresses.some(slot=>!valid(slot)||(slot.mirror&&!valid(slot.mirror))))throw Error('Invalid resource slots');
  return {
    read(players){if(!Number.isInteger(players)||players<2||players>3)throw Error('挑战模式人数无效');return addresses.slice(0,players).map(s=>({lives:heap[s.lives],bombs:heap[s.bombs]}));},
    write(stocks,offlineMask=0,mark=()=>{}){
      if(!Array.isArray(stocks)||stocks.length<2||stocks.length>3||stocks.some(s=>!s||!Number.isInteger(s.lives)||s.lives<1||s.lives>255||!Number.isInteger(s.bombs)||s.bombs<0||s.bombs>255))throw Error('挑战模式资源无效');
      function update(slot,stock){
        mark(slot.lives,1);mark(slot.bombs,1);
        heap[slot.lives]=stock.lives;heap[slot.bombs]=stock.bombs;
      }
      stocks.forEach((stock,i)=>{
        if(offlineMask&(1<<i))return;
        update(addresses[i],stock);
        if(addresses[i].mirror)update(addresses[i].mirror,stock);
      });
    },
  };
}

export function writeChallengeHud(heap,mailbox,mailboxOffset,countsOffset,counts,mark=()=>{}){
  const at=mailbox-mailboxOffset+countsOffset;
  if(!(heap instanceof Uint8Array)||!Number.isInteger(at)||at<0||at+12>heap.length||!Array.isArray(counts)||counts.length<2||counts.length>3||counts.some(n=>!Number.isInteger(n)||n<-2147483648||n>2147483647))throw Error('挑战模式 HUD 状态无效');
  mark(at,12);const view=new DataView(heap.buffer,heap.byteOffset,heap.byteLength);
  for(let i=0;i<3;i++)view.setInt32(at+i*4,counts[i]??0,true);
}
