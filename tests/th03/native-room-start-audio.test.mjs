import assert from 'node:assert/strict';
import test from 'node:test';
import {queueConfirmedAudio,confirmedAudioCommands} from '../../ports/th03/web/native-confirmed-audio.mjs';
import {prepareRoomChannel} from '../../ports/th03/web/native-room-start.mjs';
import {createRollbackMatch} from '../../ports/th03/web/native-match-rollback.mjs';

test('startup hands off early input and control in their receive order',async()=>{
 const channel={},startup=prepareRoomChannel(channel),received=[];
 channel.oninputbatch(['0','1']);
 channel.onopen();
 await startup.opened;
 channel.onmessage({data:'proof'});
 channel.oninputbatch(['2','3']);
 assert.equal(startup.attach(()=>{channel.oninputbatch=batch=>received.push(...batch);return 1;}),1);
 channel.oninputbatch(['4']);
 assert.deepEqual(received,['0','1','proof','2','3','4']);
});

test('startup rejects a failed route and never attaches after a close during loading',async()=>{
 const failure={},first=prepareRoomChannel(failure);
 first.fail(Error('route refused'));
 await assert.rejects(first.opened,/route refused/);
 const channel={},second=prepareRoomChannel(channel);
 channel.onopen();
 await second.opened;
 channel.onclose();
 assert.throws(()=>second.attach(()=>assert.fail('closed receiver installed')),/连接已关闭/);
});

test('confirmed audio yields under a burst, preserves FIFO and cancels on stop',()=>{
 const tasks=[],played=[];
 let now=0;
 const queue=queueConfirmedAudio(value=>{played.push(value);now+=2;},{now:()=>now,schedule:callback=>tasks.push(callback),onError:error=>assert.fail(error)});
 for(const frame of [0,1,2,3,4,5])queue.push(frame);
 assert.deepEqual(played,[]);
 assert.equal(tasks.length,1);
 tasks.shift()();
 assert.deepEqual(played,[0,1],'two expensive render calls spend the time slice');
 tasks.shift()();
 assert.deepEqual(played,[0,1,2,3]);
 queue.flush();
 assert.deepEqual(played,[0,1,2,3,4,5]);
 queue.push(6);queue.stop();tasks.shift()();
 assert.deepEqual(played,[0,1,2,3,4,5]);
});

test('dedup removes only the matching local shot, not a bomb or an opponent shot',()=>{
 const bomb=[8,0,18,0],local=[8,1,1,0],opponent=[8,2,1,0],data=new Uint8Array([...bomb,...opponent,...local,...local]);
 assert.deepEqual([...confirmedAudioCommands(data,0,1)],[...bomb,...opponent,...local]);
 assert.deepEqual([...confirmedAudioCommands(data,1,1)],[...bomb,...local,...local]);
});

test('speculative native shot is emitted once and correction keeps the confirmed other cues',()=>{
 const native={HEAPU8:new Uint8Array(16),HEAP32:new Int32Array(8),count:1,
  _th03_classic_scene:()=>9,_th03_classic_surrender_allowed:()=>1,_th03_classic_paused:()=>0,
  _th03_classic_touch(){},_th03_classic_assist_pair(){},_th03_classic_defer_audio(){},_th03_classic_speculative(){},
  _th03_classic_boundary:()=>0,_th03_classic_capture:()=>1,_th03_classic_restore:()=>1,_th03_semantic_replay_samples:()=>0,
  _th03_classic_audio_commands:()=>0,_th03_classic_audio_command_count(){return this.count;},
  _th03_classic_step_pair(_first,second){this.count=second===4?2:1;this.HEAPU8.set(second===4?[8,0,18,0,8,1,1,0]:[8,1,1,0]);return 0;}
 };
 const channel={send(){}},shots=[],commands=[],tasks=[];
 const audio={push(data){commands.push([...data]);},flush(){},stop(){}};
 const match=createRollbackMatch({seat:0,channel,engine:native,now:()=>0,sample:()=>0,schedule:fn=>tasks.push(fn),confirmedAudio:audio,onShot:frame=>{shots.push(frame);return true;}});
 match.tick();
 assert.deepEqual(shots,[0]);assert.deepEqual(commands,[]);
 channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame:0,input:4})});
 match.tick();
 tasks.shift()();
 assert.equal(match.rollbacks,1);
 assert.deepEqual(shots,[0,1],'rewinding frame zero does not replay its shot');
 assert.deepEqual(commands,[[8,0,18,0]],'an inserted confirmed Bomb command is kept even though the shot moved to a new slot');
 match.stop();
});
