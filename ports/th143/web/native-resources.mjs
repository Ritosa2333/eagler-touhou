// Data-only bridge for the SDL host. All I/O belongs to the caller. The Web
// worker and this host use the same archive, stage and save implementations.
import {ThArchive, anmTextures, textDescriptors} from './archive.mjs';
import {bankList, uiConstants} from './original-code.mjs';
import {readScene, sceneIdentity} from './scene-loader.mjs';
import {nativeSoundTable} from './native-sounds.mjs';
import {createScore, decodeScore, encodeScore} from './score-codec.mjs';
import {ScoreStore} from './score-store.mjs';
import {decodeReplay, decodeReplayBody, encodeReplay, replayUserBlock} from './replay-codec.mjs';
import {replayRows} from './replay-store.mjs';

import {encodeMotionReplay, readMotion} from './host-motion.mjs';
import {decodeScenePreview,encodeScenePreview} from './scene-preview-store.mjs';

import {drawSpellName} from './native-text.mjs';
import {drawStoryText} from './story-text.mjs';
import {drawNicknameText} from './nickname-text.mjs';
import {drawAchievement} from './achievement-text.mjs';

// These Web painters only issue text stamps. Keep their offsets, original
// Shift-JIS byte widths and label selection; SDL_ttf rasterizes the glyphs.
function stamps(d) {
    const result = [];
    const ctx = {fillText(text,x,y) {
        const size = Number(/(\d+)px/.exec(this.font)[1]);
        result.push({text,x,y,size,color:this.fillStyle});
    }};
    if (d.spell) drawSpellName(ctx,d);
    else if (d.story) drawStoryText(ctx,d);
    else if (d.nickname) drawNicknameText(ctx,d);
    else if (d.achievement) drawAchievement(ctx,d);
    return result;
}

let archive, bank, scene, source, score, replay;
const bytes = view => view.byteOffset === 0 && view.byteLength === view.buffer.byteLength
    ? view.buffer : view.slice().buffer;
const stageBanks = new Set([8,9,10,13,16]);

globalThis.th143Resource = async (op, params, buffer) => {
    const arg = JSON.parse(params);
    switch (op) {
    case 'open': {
        archive = new ThArchive(new Uint8Array(buffer));
        const {music,declarations,descriptors} = textDescriptors(archive,uiConstants);
        return JSON.stringify({music,declarations,descriptors,sounds:nativeSoundTable,
            banks:bankList.filter(({slot})=>slot<7 || [17,18,19,29].includes(slot))});
    }
    case 'stamps': return JSON.stringify(stamps(arg));
    case 'file': return bytes(archive.read(arg));
    case 'bank':
        bank = anmTextures(new Uint8Array(buffer));
        return JSON.stringify(bank.map(({entry,width,height})=>({entry,width,height})));
    case 'pixels': {
        const texture = bank[arg];
        bank[arg] = null;
        return bytes(texture.rgba);
    }
    case 'scene':
        scene = await readScene(name=>archive.read(name),arg.day,arg.scene,{story:arg.story});
        return JSON.stringify([...bankList.filter(({slot})=>stageBanks.has(slot)), ...scene.banks]);
    case 'stage': return bytes(scene.bytes);
    case 'story': return scene.storyBytes ? bytes(scene.storyBytes) : new ArrayBuffer(0);
    case 'restore': {
        source = buffer.byteLength ? decodeScore(new Uint8Array(buffer)) : createScore();
        score = new ScoreStore({getItem:()=>null, setItem(){}});
        score.value.records = {...source.records};
        return JSON.stringify({records:source.records,progress:Array.from(source.progress)});
    }
    case 'record': {
        const {day,scene,record,primary,earned} = arg;
        const previous = score.value.records[sceneIdentity(day,scene).key] || [0,0,0,0];
        score.trackScene(day,scene,previous,record,primary,earned);
        return 'true';
    }
    case 'save':
        return bytes(encodeScore(source,{...score.value,progress:arg}));
    case 'replay':
        replay = decodeReplay(new Uint8Array(buffer));
        return JSON.stringify({...replayRows(arg,replay),metadata:Array.from(replay.metadata),
            day:replay.day,scene:replay.scene});
    case 'body': return bytes(replay.body);
    case 'motion': return JSON.stringify([...readMotion(replay)]);
    case 'writeReplay': {
        const body = new Uint8Array(buffer);
        return bytes(arg.length ? encodeMotionReplay(body,new Map(arg)) :
            encodeReplay({...decodeReplayBody(body),users:[replayUserBlock(0,'TH143 Replay\r\nVersion 1.00a\r\n')]}));
    }
    case 'encodePreview':
        return bytes(encodeScenePreview({width:288,height:336,rgba:new Uint8Array(buffer)},arg.day,arg.scene));
    case 'preview': return bytes(decodeScenePreview(new Uint8Array(buffer),arg.day,arg.scene).rgba);
    default: throw Error('Unknown TH143 resource request');
    }
};
