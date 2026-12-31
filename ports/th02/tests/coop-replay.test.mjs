import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeReplay,encodeReplay,tickMs} from '../web/coop-replay.mjs';
import {packTouch} from '../../../common/browser/pc98-native/touch-input.js';

function header(players=2,stage=0){
    return {game:'02',players,version:3,spectatorInputOnly:true,tickMs,
        rules:[players,stage,2,3,2,0,1,2,0xffffffff,11,0]};
}

test('multiplayer replay preserves confirmed touch masks, stage splits and final digest',()=>{
    const drag=packTouch(16,{active:true,begin:true,radial:true,x:-2000,y:513});
    assert.ok(drag>2**32);
    const rows=[[16,drag,0],[1024,8,32],[0,0,0]];
    const tape=decodeReplay(encodeReplay(header(3),rows,[0,2],0xfedcba98));
    assert.deepEqual(tape.rules,header(3).rules);
    assert.deepEqual(rows.map((_,i)=>tape.row(i)),rows);
    assert.deepEqual(tape.description.stages.map(s=>[s.id,s.frames]),[[0,2],[1,1]]);
    assert.equal(tape.hash,0xfedcba98);
});

test('leaving Extra records the confirmed prefix without claiming completion',()=>{
    const tape=decodeReplay(encodeReplay(header(2,5),[[64,0,0]],[0]));
    assert.deepEqual(tape.row(0),[64,0,0]);
    assert.equal(tape.description.difficulty,4);
    assert.equal(tape.description.stages[0].id,5);
    assert.equal(tape.hash,undefined);
});

test('invalid runs cannot send corrupt input to the native player',()=>{
    const rows=[[0,0,0],[16,0,0]];
    const tape=encodeReplay(header(),rows,[0]);
    assert.throws(()=>decodeReplay(tape.slice(0,-1)));
    for(const value of [NaN,-1,1.5,256,2**45]){
        assert.throws(()=>decodeReplay(encodeReplay(header(),[[0,value,0]],[0])));
    }
    for(const starts of [[],[1],[0,0],[0,2]]){
        assert.throws(()=>decodeReplay(encodeReplay(header(),rows,starts)));
    }
    assert.throws(()=>decodeReplay(encodeReplay(header(2,5),rows,[0,1])));
    assert.throws(()=>decodeReplay(encodeReplay(header(4),rows,[0])));
});
