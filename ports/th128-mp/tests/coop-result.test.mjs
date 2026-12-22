import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createCoopResult} from '../runtime/coop-result.mjs';

function fixture(){
  const states=[],reads=[],life=new AbortController();
  const result=createCoopResult({signal:life.signal,
    makeFile:bytes=>new Promise(resolve=>reads.push({bytes,resolve})),
    publish:value=>states.push(value),onError:error=>{throw error;}});
  return {result,reads,states,life};
}

test('managed shell delegates result actions and leaves the title preview independent',async()=>{
  const source=path=>readFile(new URL(path,import.meta.url),'utf8');
  const [html,entry,css]=await Promise.all(['../site/th128.html','../site/managed-entry.mjs','../site/managed.css'].map(source));
  assert.doesNotMatch(html+css,/coop-pause|coop-hud|coop-viewport|coop-result|id="save-replay"/);
  assert.match(entry,/runtimeInfo\(\{replayResult\}\)/);
  const preview=entry.slice(entry.indexOf('async presentTitle('),entry.indexOf('async launchRoom('));
  assert.doesNotMatch(preview,/replay\.(start|command)\(/);
});

test('a recording is offered only for the current sealed result and suspends for review',async()=>{
  const {result,reads,states,life}=fixture();
  await result.show({active:true,result:'team-over'});
  assert.deepEqual(states.at(-1),{reason:'team-over',recording:false,saved:false});
  const old=result.show({active:true,result:'left',replayBytes:Uint8Array.of(1)});
  assert.equal(states.at(-1).recording,false);
  result.clear();
  const next=result.show({active:true,result:'time-limit',replayBytes:Uint8Array.of(2)});
  reads[0].resolve(new File(['old'],'old.th128mp'));await old;
  assert.equal(result.file(),null);
  const file=new File(['new'],'new.th128mp');
  reads[1].resolve(file);await next;
  assert.equal(result.file(),file);
  assert.deepEqual(states.at(-1),{reason:'time-limit',recording:true,saved:false});
  result.suspend(true);assert.equal(result.file(),null);assert.equal(states.at(-1),null);
  result.suspend(false);assert.equal(result.file(),file);
  result.saved(file);assert.equal(states.at(-1).saved,true);
  life.abort();assert.equal(result.file(),null);assert.equal(states.at(-1),null);
});
