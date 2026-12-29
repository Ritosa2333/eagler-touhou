import test from 'node:test';
import assert from 'node:assert/strict';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';

for (const port of ['th08', 'th08-mp']) {
  test(port + ' practice sections, stage selection and numeric limits', async () => {
    const {defaults, fields, normalizePractice} = await import(`../../ports/${port}/web/sdl-runtime/practice-config.mjs`);
    const {sections} = await import(`../../ports/${port}/web/sdl-runtime/practice-sections.mjs`);
    assert.equal(PRODUCT_GAMES.th08.features.thprac, true);
    assert.equal(fields.length+1,26);
    assert.equal(sections.length,121);
    assert.equal(sections.filter(section=>section.stage===9).length,17);
    assert.deepEqual([...new Set(sections.map(section=>section.id))].length,sections.length);
    for(const section of sections){
     assert(section.id>0&&section.id<10000);
     assert(section.stage>=0&&section.stage<=9);
     assert.equal(normalizePractice({stage:section.stage,section:section.id}).section,section.id);
     assert.equal(section.names.length,5);
    }
    assert.equal(normalizePractice({stage:0,section:sections.find(section=>section.stage===1).id}).section,0);
    assert.equal(normalizePractice({stage:3,section:10406}).section,10406);
    assert.equal(normalizePractice({stage:3,section:10407}).section,0);
    assert.deepEqual(normalizePractice({gauge:-20000,night:40,score:19,value:29,rank:120}),{...defaults,gauge:-10000,night:11,score:10,value:20,rank:99});
  });
}
