import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {createCoopEndingOwner,readCoopEndingAssets} from '../../../../ports/th128-mp/runtime/coop-ending.mjs';
test('a sealed main clear exclusively owns the original ending, applies media before advancing and returns to the saved result',async()=>{
 let ticks=0,acks=0,input=[],frames=[];const life=new AbortController(),delegate={index:0,stage:3,fresh:true,
 step(keys){assert.equal(acks,1,"boot media is acknowledged before tick 1");input.push(keys);ticks++;return this.snapshot();},snapshot(){return {endingTicks:ticks,media:[{serial:1,operation:8,path:'bgm/th128_09.wav',durationFrames:0,acknowledged:!!acks}],originalReturnRequested:ticks===2,returnScene:ticks===2?16:0};},
 acknowledge(command){assert.equal(command.serial,1);acks++;}};
 const owner=createCoopEndingOwner({native:delegate,signal:life.signal,paint:s=>frames.push(s.endingTicks),media:c=>assert.equal(c.operation,8),onComplete:s=>frames.push('done:'+s.returnScene)});
 await owner.advance(0);owner.key({code:'KeyZ',down:true});owner.key({code:'KeyZ',down:false});await owner.advance(20);assert.equal(acks,1);assert.equal(input[0].pressed,1);
 await owner.advance(40);assert.deepEqual(frames,[1,2,'done:16']);assert.ok(owner.finished());await owner.advance(60);assert.equal(ticks,2);
});

test('a shared-font ending accepts the verified MSG without a baked glyph table', async () => {
 const payload=Uint8Array.of(1,2,3,4);
 const receipt=(file,bytes)=>({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 const manifest=(schema)=>{
  const route={index:0,stage:3};
  for(const name of ['message','art','base','text'])route[name]=receipt('data/'+name,payload);
  const bytes=new TextEncoder().encode(JSON.stringify({schema,variant:'zh',routes:[route],routeCount:6,textContexts:118,
    sourceExecutableSHA256:'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4'}));
  return {base:'https://example.invalid/ending/',endingManifest:{...receipt('native-ending-resources.json',bytes),schema,variant:'zh'},
    async fetch(url){return new Response(String(url).endsWith('/native-ending-resources.json')?bytes:payload);}};
 };
 const signal=new AbortController().signal;
 const rendered=manifest('th128-original-rendered-native-ending-resources/1');
 const assets=await readCoopEndingAssets(rendered,3,signal);
 assert.equal(assets.textVariant,'zh');
 assert.deepEqual(assets.inputs,[payload,payload,payload,payload]);
 await assert.rejects(readCoopEndingAssets(manifest('th128-original-recorded-native-ending-resources/1'),3,signal),/route receipt/);
 const fetch=rendered.fetch;
 rendered.fetch=url=>String(url).endsWith('/message')?Promise.resolve(new Response(Uint8Array.of(0))):fetch(url);
 await assert.rejects(readCoopEndingAssets(rendered,3,signal),/asset receipt differs/);
});
