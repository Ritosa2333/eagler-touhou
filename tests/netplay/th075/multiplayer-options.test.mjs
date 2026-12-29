import test from 'node:test';
import assert from 'node:assert/strict';
import {Multiplayer,validateMultiplayerOptions} from '../../../ports/th075-mp/web/sdl-runtime/multiplayer.mjs';
globalThis.location={href:'https://example.test/runtime/th075.html'};
const base={netplayUrl:'wss://example.test/netplay?room=th075mp-1234&run=1&player=0',
  netplayMode:'lan',netplayPlayerCount:2,netplayPlayer:0,netplaySeed:1947,netplayDifficulty:1,
  netplayAdonisMode:1,netplayPredictionLimit:0,netplayInputDelay:2,netplayInputDelayAuto:false,
  netplayLoadouts:[{character:0,shot:0},{character:10,shot:8}]};
const viewer={...base,netplayPlayer:null,netplaySpectator:true,netplaySpectatorId:'viewer_1234',
  netplayUrl:base.netplayUrl.replace('player=0','spectator=viewer_1234')};

test('th075 room admission, timing and loadouts',()=>{
  assert.equal(validateMultiplayerOptions(base).spectator,false);
  for(const patch of [{netplayPlayerCount:3},{netplayAdonisMode:0},{netplayAdonisMode:2},
    {netplayPredictionLimit:1},{netplayInputDelay:10},{netplaySeed:65536},
    {netplayDifficulty:4},{netplayLoadouts:[{character:11,shot:0},{character:0,shot:0}]},
    {netplayUrl:base.netplayUrl.replace('&player=0','')}])assert.throws(()=>validateMultiplayerOptions({...base,...patch}));
  assert.equal(validateMultiplayerOptions({...base,netplayAdonisMode:0,netplayPredictionLimit:8,netplayInputDelay:0}).spectator,false);
  for(const patch of [{netplayPredictionLimit:0},{netplayPredictionLimit:9},{netplayInputDelayAuto:true}])assert.throws(()=>validateMultiplayerOptions({...base,netplayAdonisMode:0,netplayPredictionLimit:8,netplayInputDelay:0,...patch}));
  assert.equal(validateMultiplayerOptions(viewer).spectator,true);
  assert.throws(()=>validateMultiplayerOptions({...viewer,netplayUrl:viewer.netplayUrl+'&player=0'}));
  assert.throws(()=>validateMultiplayerOptions({...viewer,netplaySpectatorId:'another_1234'}));
});

test('th075 in-game character selection prepares players before connecting',async()=>{
  const calls=[];
  const core={ccall(name,_type,_types,args){calls.push([name,args]);return 0;},
    _th075_error:()=>0,UTF8ToString:()=>'preparation denied'};
  const session=new Multiplayer({core,options:{...base,netplayInGameSelection:true}});
  await assert.rejects(session.connect(),/preparation denied/);
  assert.deepEqual(calls,[['th075_mp_prepare_selection',[base.netplaySeed,base.netplayDifficulty]]]);
});

test('th075 spectators receive only the retained match and its confirmed playback range',async()=>{
  const transport={relay:{readyState:1},peers:new Map()};
  const playback=new Uint32Array(23);
  const events=[],calls=[];
  const core={
    th075ContentIdentity:'split-data',
    HEAPU32:playback,
    ccall(name,_type,_types,args){
      calls.push([name,args]);
      if(name==='th075_mp_begin')globalThis.__eaglerPeerTransport=transport;
      return 1;
    },
    _th075_mp_playback_state:()=>4,
    _th075_mp_playback_marks:()=>44,
    _th075_mp_end(){delete globalThis.__eaglerPeerTransport;},
  };
  const session=new Multiplayer({core,options:{...viewer,netplayInGameSelection:true},build:{version:'test'},
    emit:(event,fields)=>events.push({event,...fields}),onError:error=>{throw error;},isBusy:()=>true});
  try{
    await session.connect();
    assert.deepEqual(calls.map(([name])=>name),['th075_mp_begin']);
    assert.deepEqual(calls[0][1].slice(1,3),[viewer.netplaySpectatorId,2]);
    assert.equal(globalThis.__th075PeerTransport,transport);
    session.reportPlayback();
    assert.deepEqual(events,[]);
    // Native playback reports ten words including the live edge. Marks follow separately.
    playback.set([0,1,4,4,0,0,1,1,0,4],1);
    playback.set([0,0,1],11);
    session.reportPlayback();
    assert.equal(events[0].spectatorPlayback.position,1);
    assert.deepEqual(events[0].spectatorPlayback.nodes,[{id:1,kind:'match',frame:0,stage:1,bossSlots:0}]);

    playback.set([0,0,1, 3,1,1, 10,0,2, 15,1,2],11);
    playback.set([0,6,20,6,1,0,0,4,15,9],1);
    session.reportPlayback();
    let report=events.at(-1).spectatorPlayback;
    assert.deepEqual([report.min,report.edge,report.received],[0,9,20]);
    assert.deepEqual(report.nodes.map(node=>node.frame),[0,3],'the first match cannot seek into the next match');

    playback.set([10,16,20,20,0,0,1,4,15,20],1);
    session.reportPlayback();
    report=events.at(-1).spectatorPlayback;
    assert.deepEqual([report.min,report.position,report.edge],[10,16,20]);
    assert.deepEqual(report.nodes.map(node=>node.frame),[10,15]);

    playback.set([10,2,20,10,1,1,0,4,15,20],1);
    session.reportPlayback();
    report=events.at(-1).spectatorPlayback;
    assert.deepEqual([report.min,report.position,report.target],[10,10,10],'reconstructing the second match keeps its time origin');
  }finally{
    session.close();
  }
  assert.equal(globalThis.__th075PeerTransport,undefined);
});
