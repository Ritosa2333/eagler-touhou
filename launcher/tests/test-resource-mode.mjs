import {test} from 'vitest';
import assert from "node:assert/strict";
import {
  RESOURCE_MODE_HOSTED,
  RESOURCE_MODE_EXTERNAL,
  RESOURCE_MODE_IMPORT,
  normalizeResourceMode,
  gameDataFileIds,
} from "../lib/contracts/resource-mode.mjs";

test("resource mode", async () => {
assert.equal(normalizeResourceMode(), RESOURCE_MODE_HOSTED);
assert.equal(normalizeResourceMode("hosted"), RESOURCE_MODE_HOSTED);
assert.equal(normalizeResourceMode("external"), RESOURCE_MODE_EXTERNAL);
assert.equal(normalizeResourceMode("import"), RESOURCE_MODE_IMPORT);
assert.equal(normalizeResourceMode("import-only"), null);
assert.equal(normalizeResourceMode("import-partial"), null);
assert.equal(normalizeResourceMode("unknown"), null);
assert.deepEqual(gameDataFileIds({runtimeRequirement:{dataFile:'data'},components:{
  disks:{type:'pc98-disk',files:['disk-a']},ogg:{type:'ogg',files:['music']},language:{type:'language',entries:[{file:'lang'}]}
}}),['data','disk-a']);

console.log(JSON.stringify({ canonical: [RESOURCE_MODE_HOSTED, RESOURCE_MODE_EXTERNAL, RESOURCE_MODE_IMPORT], legacyReadAliases: 0 }));
});
