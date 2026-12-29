// Generate the cooperative edits and live stock locations from the Web
// adapter. The executable stays in the player's private disk image.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Fat12} from '../web/solo-fat12.js';
import {installConfig} from '../web/launch-config.js';
import {prepareHud,bossResistance,stockSlots} from '../web/netplay/challenge.mjs';
import {installDimBody} from '../web/managed-dim-body.mjs';
import {installBossResistance,updateBossResistance} from '../../../common/browser/pc98-boss-resistance.mjs';
import {createChallengeStocks} from '../../../common/browser/pc98-challenge-stocks.mjs';
import {installChallengeHud} from '../../../common/browser/pc98-challenge-hud-install.mjs';

const read=name=>readFileSync(new URL('../web/'+name,import.meta.url));
const json=name=>JSON.parse(read(name+'.json'));
const overlays=json('netplay/native-pause-overlay').languages;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
let layout;
let header='#pragma once\n#include "Challenge.hpp"\nnamespace th04 {\n';
for(const language of ['cn','jp']) {
    const suffix=language==='jp'?'-jp':'';
    const patch=json('patch'+suffix),meta=json('disk'+suffix),overlay=overlays[language];
    const disk=Uint8Array.from(gunzipSync(read('th04-coop'+suffix+'.hdi.gz')));
    assert.equal(disk.length,meta.size);
    assert.equal(digest(disk),meta.sha256);
    const fat=new Fat12(disk),entry=fat.find('GENSO/MAIN.EXE');
    const original=fat.read(entry);
    assert.equal(digest(original),overlay.sourceMainSha256);
    assert.equal(overlay.codeSegment,patch.code_segment);
    assert.equal(overlay.dataSegment,patch.data_segment);

    // Leave the launch settings for the native runtime. The Web installer
    // selects the same bullet speed independently of the current loadouts.
    installConfig(disk,patch,patch.launch_config.defaults);
    const main=fat.read(entry);
    installBossResistance(main,bossResistance,patch);
    // The native host already drives the original pause menu via Escape.
    const hud=installChallengeHud(main,prepareHud,patch);
    patch.data_segment+=hud.addedParagraphs;
    const output=installDimBody(hud.bytes,patch,true);
    const offset=hud.countsOffset;
    const base=(original[8]+original[9]*256+patch.code_segment)*16;
    const at=base+offset,gap=output.length-original.length;
    assert(at>=0 && at<original.length && gap>0 && gap%16===0 && output.length<(1<<24));
    const baseline=createChallengeStocks(2).begin()[0];
    assert.equal(baseline.bombs,0);
    const resistance=bossResistance.scale+bossResistance.numerator;
    const multipliers=Array.from({length:4},(_,alive)=>{
        const heap=new Uint8Array(0x10000);
        heap[patch.offline_mask_cs_offset]=(7<<alive)&7;
        updateBossResistance(heap,bossResistance,patch.mailbox_cs_offset,patch,3);
        return heap[resistance];
    });
    const slots=stockSlots(0,patch,0);
    const {lives:stocks,mirror}=slots[0],stride=patch.resource_schema.stride;
    const {out}=bossResistance.slots(0,patch);
    for(const [i,slot] of slots.entries()){
        assert.equal(slot.lives,stocks+i*stride);
        assert.equal(slot.bombs,slot.lives+1);
        assert.equal(out[i],slot.lives+2);
    }
    const current={size:original.length,at,gap,offset,stocks,stride,
        mirrorLives:mirror.lives,mirrorBombs:mirror.bombs,
        paused:patch.native_pause_cs_offset,offline:patch.offline_mask_cs_offset,
        resistance,lives:baseline.lives,multipliers,edits:[]};
    const aligned=new Uint8Array(output.length);
    aligned.set(original.subarray(0,at));
    aligned.set(original.subarray(at),at+gap);
    // A 24-bit offset and its replacement byte describe one final edit.
    const {edits}=current;
    for(let i=0;i<output.length;i++)
        if(output[i]!==aligned[i])edits.push(i*256+output[i]);
    if(layout)assert.deepEqual(current,layout,'TH04 challenge layouts differ between editions');
    layout=current;
}
const {multipliers,edits,...properties}=layout;
header+='inline constexpr unsigned challengeEdits[]{'+edits.join(',')+'};\n';
header+='inline constexpr Th04Challenge challenge{';
for(const [name,value] of Object.entries(properties)) header+='.'+name+'='+value+',';
header+='.multipliers={'+multipliers.join(',')+'},';
header+='.edits=challengeEdits,.count='+edits.length+'};\n';
process.stdout.write(header+'}\n');
