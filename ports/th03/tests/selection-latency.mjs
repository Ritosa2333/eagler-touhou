import assert from 'node:assert/strict';

// Read the actual P1 cursor painted into the native canvas, not the engine's
// selection index: the index can already be new while the old page is shown.
export async function measureSelectionLatency(page, frame) {
  await page.bringToFront();
  await frame.$eval('#canvas', canvas => canvas.focus());
  await frame.evaluate(() => {
    const canvas=document.querySelector('#canvas');
    const context=canvas.getContext('2d',{alpha:false});
    const draw=context.putImageData.bind(context);
    const probe=window.__th03SelectionLatency={row:-1,at:0};
    context.putImageData=(image,...args)=>{
      draw(image,...args);
      const data=image.data;
      for(let y=128;y<320;y++){
        let red=0;
        for(let x=240;x<272;x++){
          const offset=(y*640+x)*4;
          if(data[offset]>192&&data[offset+1]<80&&data[offset+2]<80)red++;
        }
        if(red>=5){
          const row=Math.floor((y-128)/20);
          if(row!==probe.row){probe.row=row;probe.at=performance.now();}
          break;
        }
      }
    };
  });
  await frame.waitForFunction(()=>window.__th03SelectionLatency.row===0,{timeout:6000});
  const delays=[];
  for(let index=0;index<8;index++){
    const direction=index%2===0?'ArrowDown':'ArrowUp';
    // Vary the arrival phase within the native 3-vblank selection cycle.
    await new Promise(resolve=>setTimeout(resolve,16*index));
    const start=await frame.evaluate(()=>performance.now());
    await page.keyboard.down(direction);
    try{
      await frame.waitForFunction(row=>window.__th03SelectionLatency.row===row,{timeout:1500},1-index%2);
      delays.push(await frame.evaluate(start=>Math.round(window.__th03SelectionLatency.at-start),start));
    }finally{await page.keyboard.up(direction);}
    await new Promise(resolve=>setTimeout(resolve,90));
  }
  assert(delays.every(value=>value>0),'cursor moves must follow the key events');
  console.log('Selection key → canvas (ms)',delays);
}
