import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {nativeReplayToFile} from '../../../../ports/th128/site/runtime/sound.mjs';
import {attachThprac128Replay, readThprac128Replay} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import {createThprac128Session} from '../../../../ports/th128/site/runtime/thprac128.mjs';
import {validateThprac128ToolHistory} from '../../../../ports/th128/site/runtime/thprac128-tools.mjs';

test('actual RPY PRAC extension preserves completed native frame tool and speed schedules',()=>{
 assert.ok(process.env.TH128_THPRAC_REPLAY_RAW,'Set TH128_THPRAC_REPLAY_RAW to an archived native recording');
 assert.equal(typeof validateThprac128ToolHistory,'function');
 const raw=fs.readFileSync(process.env.TH128_THPRAC_REPLAY_RAW),file=nativeReplayToFile(new Uint8Array(raw)),session=createThprac128Session({stage:2,section:10302,score:1234567890,motivation:54321,perfect_freeze:12345,ice_power:6789,ice_area:800},1),identity={coreSHA256:'1'.repeat(64),resourceSHA256:'2'.repeat(64)},tools={events:[[0,1],[1,0]],speed:[[0,{fps:120,slow:15,fast:2,free:false}]]};const result=readThprac128Replay(attachThprac128Replay(file,session,{...identity,tools}));assert.deepEqual(result.tools,tools);assert.throws(()=>attachThprac128Replay(file,session,{...identity,tools:{events:[[3,1]],speed:[]}}),/frame|history|schedule/i);});
