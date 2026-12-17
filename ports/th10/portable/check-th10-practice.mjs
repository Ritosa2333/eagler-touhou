import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';
import {defaults,fields,normalizePractice} from '../web/sdl-runtime/practice-config.mjs';
export const sections=[0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6].map((stage,i)=>({stage,id:i+1}));
const validSection=(stage,id)=>id>=10000
 ? Math.floor(id/100)===101+stage&&id%100>0&&id%100<=[5,5,7,8,6,4,6][stage]
 : sections[id-1]?.stage===stage;
const normalized=input=>normalizePractice(input,validSection);
assert.equal(fields.length+1,15);
assert.equal(sections.length,68);
assert.equal([...new Set(sections.map(section=>section.id))].length,sections.length);
for(const section of sections){
 assert(section.id>0&&section.id<10000);
 assert(section.stage>=0&&section.stage<=6);
 assert.equal(normalized({stage:section.stage,section:section.id}).section,section.id);
}
assert.equal(normalized({stage:0,section:sections.find(section=>section.stage===1).id}).section,0);
assert.equal(normalized({stage:3,section:10406}).section,10406);
assert.equal(normalized({stage:3,section:10409}).section,0);
assert.deepEqual(normalized({faith:19,score:19,life:99,power:999,faith_bar:999,st6_boss9_spd:999,real_bullet_sprite:'x'}),{...defaults,faith:10,score:10,life:9,power:100,faith_bar:130,st6_boss9_spd:160,real_bullet_sprite:false});
assert.equal(normalized({faith:-20000}).faith,0);
const shell=readFileSync(resolve(import.meta.dirname,'../web/sdl-runtime/shell.mjs'),'utf8');
for(const anchor of ["case 'thprac-mouse'",'practice=createPractice','practice?.tick()','practice?.configure(options)',"typeof core.practice_enable==='function'"])assert(shell.includes(anchor),anchor);
const practice=readFileSync(resolve(import.meta.dirname,'../web/sdl-runtime/practice.mjs'),'utf8');
assert(!practice.includes("emit('thprac-session'"),'TH10 must keep live practice state Runtime-owned');
const purple=readFileSync(resolve(import.meta.dirname,'../../../common/third_party/thprac/thprac/src/thprac/thprac_th10.cpp'),'utf8');
for(const name of ['th10_prac_menu','th10_patch_main','th10_rep_save','th10_logo','th10_enemy_muteki','th10_st4_std','THRepPowerFix','THStage6STD','THStage4ANM','th10_inf_lives','th10_faith','th10_bgm','th10_bossmovedown','th10_real_bullet_sprite'])
 assert(purple.includes(name+'('),name);
const host=readFileSync(resolve(import.meta.dirname,'../web/cpp/sdl/GameHost.cpp'),'utf8');
assert(host.includes('THPrac::Sdl::filter_keyboard(keys)'));
assert(host.includes('THPrac::TH10::section_valid'));
assert.equal(PRODUCT_GAMES.th10.features.thprac,true);
