import {test} from 'vitest';
import assert from "node:assert/strict";
import {
  RESOURCE_MODE_HOSTED,
  RESOURCE_MODE_EXTERNAL,
  RESOURCE_MODE_IMPORT,
  normalizeResourceMode,
  gameDataFileIds,
  originalResourceFileIds,
  originalResourcesRequireImport,
} from "../lib/contracts/resource-mode.mjs";

test("resource mode", async () => {
assert.equal(normalizeResourceMode(), RESOURCE_MODE_HOSTED);
assert.equal(normalizeResourceMode("hosted"), RESOURCE_MODE_HOSTED);
assert.equal(normalizeResourceMode("external"), RESOURCE_MODE_EXTERNAL);
assert.equal(normalizeResourceMode("import"), RESOURCE_MODE_IMPORT);
assert.equal(normalizeResourceMode("import-only"), null);
assert.equal(normalizeResourceMode("import-partial"), null);
assert.equal(normalizeResourceMode("unknown"), null);
const th075={runtimeRequirement:{dataFile:'index',th075Resources:1},components:{
  resources:{type:'resource',files:['texture','script','catalog']},ogg:{type:'music',files:['track']},language:{type:'language',entries:[{file:'translation'}]},
}};
assert.deepEqual(gameDataFileIds(th075),['index','texture','script','catalog']);
assert.deepEqual(originalResourceFileIds(th075),['index','texture','script','catalog','track'],'import-only publication excludes every original small file');
assert.deepEqual(gameDataFileIds({runtimeRequirement:{dataFile:'data'},components:{
  disks:{type:'pc98-disk',files:['disk-a']},ogg:{type:'ogg',files:['music']},language:{type:'language',entries:[{file:'lang'}]}
}}),['data','disk-a']);
assert.deepEqual(originalResourceFileIds({runtimeRequirement:{dataFile:'data'},components:{
  disks:{type:'pc98-disk',files:['disk-a']},ogg:{type:'ogg',files:['music']},
  midi:{type:'midi',files:['midi']},localMusic:{type:'music',files:['local-song']},language:{type:'language',entries:[{file:'lang'}]}
}}),['data','disk-a','music','midi','local-song']);
assert.equal(originalResourcesRequireImport({shared:{resourceMode:'hosted',gameDataImportOnly:true}}),true);
assert.equal(originalResourcesRequireImport({shared:{resourceMode:'hosted'}}),false);
assert.equal(originalResourcesRequireImport({shared:{resourceMode:'import'}}),true);

console.log(JSON.stringify({ canonical: [RESOURCE_MODE_HOSTED, RESOURCE_MODE_EXTERNAL, RESOURCE_MODE_IMPORT], legacyReadAliases: 0 }));
});
