// --main runs the non-Worker path. --manual also enables the interactive rescue checks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {standalone} from '../../runtime/th04/standalone.mjs';

function injectBullet(heap,mailbox,patch,state){
  if(!state||state.p2Inv||state.p2Miss)throw Error('P2 is not vulnerable');
  const data=mailbox-patch.mailbox_cs_offset+(patch.data_segment-patch.code_segment)*16;
  const view=new DataView(heap.buffer,heap.byteOffset,heap.byteLength);
  if(view.getInt16(data+0x464e,true)/16!==state.p1[0])throw Error('unexpected native player layout');
  for(let i=0;i<440;i++){
    const at=data+0x5a22+i*26;
    if(heap[at])continue;
    heap.fill(0,at,at+26);
    heap[at]=1;heap[at+1]=2;
    for(const offset of [2,6]){
      view.setInt16(at+offset,state.p2[0]*16,true);
      view.setInt16(at+offset+2,state.p2[1]*16,true);
    }
    heap[at+0x12]=heap[at+0x13]=2;
    return;
  }
  throw Error('no free projectile slot');
}

const manual=process.argv.includes('--manual');
const main=manual||process.argv.includes('--main');
const browser=await launchBrowser({headless:!manual});
try{
  const page=await browser.newPage();
  const fixture=await readFile(new URL('./local-coop.js',import.meta.url),'utf8');
  await standalone(page,main?'local.html?runtime=main':'local.html',{
    'lab.js':injectBullet+'\n'+fixture,
    'solo-worker.js':injectBullet+`
      const originalDispatch=dispatch;
      dispatch=async message=>{
        if(message.method!=='coopHit')return originalDispatch(message);
        const state=coop.read();
        injectBullet(emulator.module.HEAPU8,state.at,patch,state);
      };`
  });
  if(manual){
    await page.waitForEvent('close',{timeout:0});
  }else{
    await page.locator('#start').click();
    await page.waitForFunction(()=>document.querySelector('#selftest')?.disabled===false,null,{timeout:90000});
    const mode=await page.locator('#tests').evaluate(node=>node.parentNode.dataset.mode);
    assert.equal(mode,main?'main':'worker');
    for(const id of ['selftest','hit-test']){
      await page.locator('#tests').evaluate(node=>node.textContent='');
      await page.waitForFunction(id=>!document.getElementById(id).disabled,id);
      await page.locator('#'+id).evaluate(node=>node.click());
      await page.waitForFunction(()=>/^(通过|未通过|检查中止)/.test(document.querySelector('#tests').textContent));
      const result=await page.locator('#tests').textContent();
      assert.match(result,/^通过/);
      console.log(result);
    }
  }
}finally{await browser.close();}
