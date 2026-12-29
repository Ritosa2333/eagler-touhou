import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const module=await WebAssembly.compile(await readFile(new URL('../../ports/th01/web/game.wasm',import.meta.url)));
const width=640,height=400;
function game(positions){
  const core=new WebAssembly.Instance(module).exports;
  core.th_init(positions.length,1,123,0);
  core.th_set_netplay_rules(1);
  core.th_stage_command(14,0,2,0,0,0);
  for(let i=0;i<160;i++)core.th_step(0,0,0);
  positions.forEach((x,slot)=>core.th_debug_position(slot,x));
  core.th_step(0,0,0);
  return core;
}
function image(core,seat=-1){
  if(seat===-1)core.th_render();else core.th_render_for_slot(seat);
  return new Uint32Array(core.memory.buffer,core.th_pixels(),width*height).slice();
}
function blend(front,back){
  let result=0xff000000;
  for(const shift of [0,8,16]){
    const f=(front>>>shift)&255,b=(back>>>shift)&255;
    result|=Math.round((3*f+b)/4)<<shift;
  }
  return result>>>0;
}

test('each netplay seat sees only its teammates blended at 75% opacity',()=>{
  for(const seats of [2,3]){
    const positions=[128,304,464].slice(0,seats),core=game(positions),opaque=image(core);
    const background=image(game([16,48,80].slice(0,seats)));
    const checksum=core.th_net_checksum();
    for(let local=0;local<seats;local++){
      const view=image(core,local);
      const expected=opaque.slice();
      for(let slot=0;slot<seats;slot++)if(slot!==local){
        let changed=0;
        for(let y=368;y<height;y++)for(let x=positions[slot];x<positions[slot]+32;x++){
          const at=y*width+x;
          expected[at]=blend(opaque[at],background[at]);
          if(expected[at]!==opaque[at])changed++;
        }
        assert(changed>100,'the teammate is visible in this test frame');
      }
      assert.deepEqual(view,expected,`${seats} seats, viewing seat ${local}`);
      assert.equal(core.th_net_checksum(),checksum);
      assert.deepEqual(image(core),opaque,'spectator and replay rendering retain the opaque frame');
    }
  }
});

test('overlapping teammates blend in native draw order, with the local sprite last and opaque',()=>{
  const x=304,core=game([128,x,x]),view=image(core,0);
  const bg=image(game([16,48,80])),first=image(game([16,x,48])),second=image(game([16,48,x]));
  let overlap=0;
  for(let y=368;y<height;y++)for(let col=x;col<x+32;col++){
    const at=y*width+col;
    if(first[at]!==bg[at]&&second[at]!==bg[at]){
      assert.equal(view[at],blend(second[at],blend(first[at],bg[at])),`(${col}, ${y})`);
      overlap++;
    }
  }
  assert(overlap>100);
  const all=game([x,x,x]);
  for(let seat=0;seat<3;seat++){
    const justLocal=[16,48,80];justLocal[seat]=x;
    const expected=image(game(justLocal)),actual=image(all,seat);
    for(let y=368;y<height;y++)for(let col=x;col<x+32;col++){
      const at=y*width+col;
      if(expected[at]!==bg[at])assert.equal(actual[at],expected[at]);
    }
  }
});

test('About is a native solo title option with its own rendered page',()=>{
  const core=game([128]);core.th_menu_open(1,0);
  const title=image(core),poster=image(core,-2);
  assert.notDeepEqual(title,poster);
  core.th_menu_input(0);assert.equal(core.th_get(51,0),5);
  const selected=image(core);
  for(const key of [4,5]){
    core.th_menu_input(4);
    assert.equal(core.th_get(50,0),14);
    assert.notDeepEqual(image(core),selected);
    assert.equal(core.th_get(50,0),14,'rendering does not change the native menu');
    core.th_menu_input(key);
    assert.equal(core.th_get(50,0),1);
    assert.deepEqual(image(core),selected);
  }
  core.th_menu_input(1);assert.equal(core.th_get(51,0),0);
  assert.deepEqual(image(core),title);
  const team=game([128,304]);team.th_menu_open(1,0);team.th_menu_input(0);
  assert.equal(team.th_get(51,0),4,'network play retains the previous title layout');
});
