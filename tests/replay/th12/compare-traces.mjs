import fs from 'node:fs';import path from 'node:path';
import {categories,difference,finiteTree,compareGameplayFiles} from './trace-stream.mjs';
export function validateTrace(trace){
  if(trace?.schema!=='th12-gameplay-trace/1')throw Error('Incompatible state schema');
  for(const key of ['replaySha256','executableSha256','resourceSha256','stateSchemaSha256'])if(!/^[0-9a-f]{64}$/.test(trace.identity?.[key]||''))throw Error('Missing identity '+key);
  if(!Array.isArray(trace.ticks)||!trace.ticks.length||trace.completion?.complete!==true||trace.completion?.ticks!==trace.ticks.length)throw Error('Incomplete trace');
  for(let i=0;i<trace.ticks.length;i++){const tick=trace.ticks[i];if(tick.frame!==i)throw Error('Missing, shifted or reordered tick '+i);finiteTree(tick);for(const category of categories)if(!(category in tick))throw Error('Missing authoritative category '+category);}
}
export function compareTraces(expected,actual){
  validateTrace(expected);validateTrace(actual);
  if(difference(expected.identity,actual.identity,'identity'))throw Error('Identity-incompatible traces');
  if(expected.ticks.length!==actual.ticks.length)throw Error('Different trace lengths');
  for(let i=0;i<expected.ticks.length;i++){const mismatch=difference(expected.ticks[i],actual.ticks[i]);if(mismatch)return {status:'diverged',frame:i,...mismatch};}
  return {status:'pass',ticks:expected.ticks.length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
  const [expected,actual]=process.argv.slice(2);if(!expected||!actual)throw Error('Provide expected and candidate trace files');
  if(expected.endsWith('.jsonl')!==actual.endsWith('.jsonl'))throw Error('Do not compare incompatible trace containers');
  const report=expected.endsWith('.jsonl')?await compareGameplayFiles(expected,actual):compareTraces(JSON.parse(fs.readFileSync(expected)),JSON.parse(fs.readFileSync(actual)));console.log(JSON.stringify(report,null,2));if(report.status!=='pass')process.exitCode=1;
}
