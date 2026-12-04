import {test,beforeEach,vi} from 'vitest';
import assert from 'node:assert/strict';
const fixture=vi.hoisted(()=>({modes:['lazy','normal']}));
vi.mock('../../src/contracts/product-catalog.mts',async original=>{
  const catalog=await original();
  return {...catalog,multiplayerConfigForProduct:product=>product==='th075mp'
    ? {...catalog.multiplayerConfigForProduct(product),resourcePreparation:{modes:fixture.modes,manifest:'th075MultiplayerAssets'}}
    : catalog.multiplayerConfigForProduct(product)};
});
import {resourcePreparationModes,usesLazyResources} from '../../app/services/resource-preparation.ts';
import {createMultiplayerPreferenceStore} from '../../src/launcher/multiplayer-preferences.mts';
beforeEach(()=>fixture.modes=['lazy','normal']);
const host=()=>({shared:{resourceMode:'external'},games:{th075:{th075MultiplayerAssets:{path:'assets/index.json',sha256:'a'.repeat(64)}}}});
const empty={generation:null,installation:null};
test('installation modes are multiplayer capabilities and require a published source',()=>{
  assert.deepEqual(resourcePreparationModes('th075',host()),['normal']);
  assert.deepEqual(resourcePreparationModes('th075mp',host()),['lazy','normal']);
  assert.deepEqual(resourcePreparationModes('th06mp',host()),['normal']);
  const site=host();delete site.games.th075.th075MultiplayerAssets;
  assert.deepEqual(resourcePreparationModes('th075mp',site),['normal']);
});
test('a local import wins over an earlier on-demand choice',()=>{
  assert.equal(usesLazyResources('th075mp',host(),empty,'lazy'),true);
  assert.equal(usesLazyResources('th075mp',host(),{generation:{id:'local'},installation:{source:'local'}},'lazy'),false);
  assert.equal(usesLazyResources('th075mp',host(),empty,'normal'),false);
  assert.equal(usesLazyResources('th075mp',host(),empty),false);
});
test('a lazy-only product needs no installation choice and cannot offer unavailable normal installation',()=>{
  fixture.modes=['lazy'];
  assert.deepEqual(resourcePreparationModes('th075mp',host()),['lazy']);
  assert.equal(usesLazyResources('th075mp',host(),empty),true);
  const site=host();site.shared.resourceMode='import';
  assert.deepEqual(resourcePreparationModes('th075mp',site),[]);
});
test('resource choices persist per multiplayer product and survive unavailable storage during the session',()=>{
  const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  createMultiplayerPreferenceStore({storage}).persistResourceMode('th075mp','normal');
  const restored=createMultiplayerPreferenceStore({storage});
  assert.equal(restored.resourceMode('th075mp'),'normal');assert.equal(restored.resourceMode('th06mp'),null);
  const blocked=createMultiplayerPreferenceStore({storage:{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}}});
  blocked.persistResourceMode('th075mp','lazy');assert.equal(blocked.resourceMode('th075mp'),'lazy');
});
