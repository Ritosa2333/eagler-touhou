import {test} from 'vitest';
import assert from "node:assert/strict";
import { buildMultiplayerRuntimeOptions } from "../.cache/build/browser/assets/launcher/multiplayer-runtime-options.mjs";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";

test("multiplayer runtime options", async () => {
const th06 = {
  playerCounts: PRODUCT_GAMES.th06.multiplayer.playerCounts,
  difficulties: PRODUCT_GAMES.th06.multiplayer.difficulties,
  loadouts: PRODUCT_GAMES.th06.multiplayer.loadouts,
};
const th07 = {
  playerCounts: PRODUCT_GAMES.th07.multiplayer.playerCounts,
  difficulties: PRODUCT_GAMES.th07.multiplayer.difficulties,
  loadouts: PRODUCT_GAMES.th07.multiplayer.loadouts,
};
const th12 = PRODUCT_GAMES.th12.multiplayer;
const base = {
  url: "wss://relay.example.test/netplay?room=th06mp-1234&run=1&player=0",
  player: 0,
  playerCount: 2,
  seed: 1234,
  difficulty: 4,
  spectator: false,
  spectatorId: "",
  spectatorCount: 2,
  iceServers: [{ urls: "stun:example.test" }],
  loadouts: [
    { character: 0, shot: 0 },
    { character: 1, shot: 1 },
    { character: 2, shot: 0 },
  ],
};

assert.deepEqual(buildMultiplayerRuntimeOptions(base, th06), {
  netplayMode: "lan",
  netplayUrl: base.url,
  netplayPlayer: 0,
  netplayPlayerCount: 2,
  netplaySeed: 1234,
  netplayDifficulty: 4,
  netplayInputDelay: 0,
  netplaySpectator: false,
  netplaySpectatorId: "",
  netplaySpectatorCount: 2,
  netplayIceServers: base.iceServers,
  netplayLoadouts: base.loadouts.slice(0, 2),
}, "Runtime options must use only the active player-count prefix of loadouts");
const th08Timing=buildMultiplayerRuntimeOptions({ ...base, inputDelay: 4, predictionLimit: 2 }, th06);
for(const playerCount of [2,3]){
  const input={...base,url:base.url.replace('th06mp','th12mp'),playerCount,difficulty:4,inputDelay:0,
    loadouts:[{character:0,shot:0},{character:1,shot:1},{character:2,shot:1}]};
  const direct=buildMultiplayerRuntimeOptions({...input,adonisMode:0},th12);
  assert.equal(direct.netplayPredictionLimit,12);assert.equal(direct.netplayInputDelay,0);assert.equal(direct.netplayInputDelayAuto,false);
  const automatic=buildMultiplayerRuntimeOptions({...input,adonisMode:1,inputDelayAuto:true},th12);
  assert.equal(automatic.netplayPredictionLimit,0);assert.equal(automatic.netplayInputDelayAuto,true);
  assert.equal(automatic.netplayLoadouts.length,playerCount);
}
for (const [product, limit] of [['th075mp', 8], ['th12mp', 12], ['th14mp', 12], ['th15mp', 12]]) {
  const input = {...base, difficulty: 1, inputDelay: 0, url: base.url.replace('th06mp', product)};
  const config = PRODUCT_GAMES[product.slice(0, -2)].multiplayer;
  const enabled = buildMultiplayerRuntimeOptions({...input, loadouts: config.loadouts.slice(0, 2)}, config);
  if(product==='th075mp'){
    assert.equal(config.inGameCharacterSelection,true);
    assert.equal(enabled.netplayInGameSelection,true);
    assert.equal(enabled.netplayDifficulty,input.difficulty);
  }
  assert.equal(enabled.netplayAdonisMode, 0, `${product}: default rollback`);
  assert.equal(enabled.netplayPredictionLimit, limit);
  const disabled = buildMultiplayerRuntimeOptions({...input, loadouts: config.loadouts.slice(0, 2), adonisMode: 1}, config);
  assert.equal(disabled.netplayAdonisMode, 1, `${product}: explicit pure delay`);
  assert.equal(disabled.netplayPredictionLimit, 0);
}
const th14=PRODUCT_GAMES.th14.multiplayer;
const th14Room={...base,url:base.url.replace('th06mp','th14mp'),playerCount:3,inputDelay:3};
assert.equal(buildMultiplayerRuntimeOptions(th14Room,th14).netplayInputDelay,0);
assert.equal(buildMultiplayerRuntimeOptions({...th14Room,adonisMode:1},th14).netplayInputDelay,3);
assert.throws(()=>buildMultiplayerRuntimeOptions({...th14Room,predictionLimit:8},th14),/12 帧/);
const th16 = PRODUCT_GAMES.th16.multiplayer;
const th16Room = {...base, url: base.url.replace('th06mp', 'th16mp'), playerCount: 3, inputDelay: 2,
  adonisMode: 1, difficulty: 1, loadouts: [{character: 0, shot: 0}, {character: 1, shot: 2}, {character: 3, shot: 3}]};
const th16Options = buildMultiplayerRuntimeOptions(th16Room, th16);
assert.equal(th16Options.netplayAdonisMode, 1);
assert.equal(th16Options.netplayInputDelay, 2);
assert.equal(th16Options.netplayPredictionLimit, 0);
assert.deepEqual(th16Options.netplayLoadouts, th16Room.loadouts);
assert.equal(th16Options.netplayPrivateSeasonItems, true);
assert.equal(buildMultiplayerRuntimeOptions({...th16Room, privateSeasonItems: false}, th16).netplayPrivateSeasonItems, false);
assert.throws(() => buildMultiplayerRuntimeOptions({...th16Room, privateSeasonItems: 'false'}, th16), TypeError);
assert.throws(() => buildMultiplayerRuntimeOptions({...base, privateSeasonItems: false}, th06), TypeError);
const th16Rollback = buildMultiplayerRuntimeOptions({...th16Room, adonisMode: undefined,
  challengeMode: true, challengeKeepBullets: true}, th16);
assert.equal(th16Rollback.netplayAdonisMode, 0);
assert.equal(th16Rollback.netplayInputDelay, 0);
assert.equal(th16Rollback.netplayInputDelayAuto, false);
assert.equal(th16Rollback.netplayPredictionLimit, 12);
assert.equal(th16Rollback.netplayChallengeMode, true);
assert.equal(th16Rollback.netplayChallengeKeepBullets, true);
assert.throws(() => buildMultiplayerRuntimeOptions({...th16Room, adonisMode: 0, predictionLimit: 8}, th16), /12 帧/);
assert.throws(() => buildMultiplayerRuntimeOptions({...th16Room, challengeKeepBullets: true}, th16), /bullet clearing/);
const th17=PRODUCT_GAMES.th17.multiplayer;
const th17Room={...base,url:base.url.replace('th06mp','th17mp'),playerCount:3,inputDelay:2,
  loadouts:[{character:0,shot:0},{character:1,shot:1},{character:2,shot:2}]};
const th17Options=buildMultiplayerRuntimeOptions(th17Room,th17);
assert.equal(th17Options.netplayAdonisMode,0);
assert.equal(th17Options.netplayInputDelay,0);
assert.equal(th17Options.netplayPredictionLimit,12);
const th17Delay=buildMultiplayerRuntimeOptions({...th17Room,adonisMode:1},th17);
assert.equal(th17Delay.netplayAdonisMode,1);
assert.equal(th17Delay.netplayInputDelay,2);
assert.equal(th17Delay.netplayPredictionLimit,0);
assert.deepEqual(th17Options.netplayLoadouts,th17Room.loadouts);
assert.throws(()=>buildMultiplayerRuntimeOptions({...th17Room,predictionLimit:4},th17),/12 帧/);
for (const product of ['th06mp','th07mp','th075mp','th08mp','th09mp','th10mp','th11mp','th12mp','th15mp']) {
  const input = {...base, difficulty: 1, inputDelay: 0, ...(product === 'th15mp' ? {adonisMode: 1} : {}), url: base.url.replace('th06mp', product)};
  assert.equal(buildMultiplayerRuntimeOptions({...input, preferTurn: true}, th06).netplayPreferTurn, true, product);
  assert.equal(buildMultiplayerRuntimeOptions({...input, preferTurn: false}, th06).netplayPreferTurn, undefined, product);
}
assert.throws(() => buildMultiplayerRuntimeOptions({...base, preferTurn: 'true'}, th06), /TURN/);
assert.equal(th08Timing.netplayInputDelay, 0);
assert.equal(th08Timing.netplayPredictionLimit, 2);
const inputDelayOnly=buildMultiplayerRuntimeOptions({ ...base, inputDelay: 3 }, th06);
assert.equal(inputDelayOnly.netplayInputDelay, 0);
assert.equal("netplayPredictionLimit" in inputDelayOnly, false,
  "TH09/TH10 input delay must not silently override each title's rollback limit");

const adonisBase={...base,url:base.url.replace('th06mp-','th09mp-'),inputDelay:9,adonisMode:1};
for(const product of ['th08mp','th09mp','th10mp'])for(const adonisMode of [1,2]){
  const options=buildMultiplayerRuntimeOptions({...adonisBase,url:adonisBase.url.replace('th09mp',product),adonisMode},th06);
  assert.equal(options.netplayAdonisMode,adonisMode===2?0:1);
  assert.equal(options.netplayInputDelay,adonisMode===2?0:9);
}
for(const inputDelay of [0,1,3,9]) {
  const value=buildMultiplayerRuntimeOptions({...adonisBase,adonisMode:0,inputDelay},th06);
  assert.equal(value.netplayAdonisMode,0);assert.equal(value.netplayInputDelay,0);
}
for(const inputDelay of [-1,10,1.5,NaN])assert.throws(()=>buildMultiplayerRuntimeOptions({...adonisBase,adonisMode:0,inputDelay},th06),/输入延迟/);
for(const product of ['th06mp','th07mp','th08mp','th09mp','th10mp','th11mp','th12mp','th15mp']) {
  const options=buildMultiplayerRuntimeOptions({...base,url:base.url.replace('th06mp',product),adonisMode:0,inputDelay:1},th06);
  assert.equal(options.netplayInputDelay,0,`${product} rollback cannot retain a hidden one-frame input delay`);
}
for(const product of ['th08mp','th10mp']) {
  const stable={...base,url:base.url.replace('th06mp',product),inputDelay:3};
  const options=buildMultiplayerRuntimeOptions(stable,th06);
  assert.equal(options.netplayInputDelay,0);
  assert.equal('netplayAdonisMode' in options,false);
  assert.equal('netplayInputDelayAuto' in options,false);
  assert.equal('netplayPredictionReserve' in options,false);
  assert.equal(buildMultiplayerRuntimeOptions({...stable,adonisMode:1},th06).netplayAdonisMode,1);
}
for(const adonisMode of [-1,3,1.5,NaN])assert.throws(()=>buildMultiplayerRuntimeOptions({...adonisBase,adonisMode},th06),/Adonis/);
for(const inputDelay of [-1,10,1.5,NaN])assert.throws(()=>buildMultiplayerRuntimeOptions({...adonisBase,inputDelay},th06),/Adonis/);
assert.throws(()=>buildMultiplayerRuntimeOptions({...base,adonisMode:1,inputDelay:3},th06),/不支持 Adonis/);

for (const spectator of [false,true]) {
  const value = buildMultiplayerRuntimeOptions({...base, url:base.url.replace('th06mp','th09mp'), spectator, spectatorId:spectator?'viewer123456':'', difficulty:1}, th06);
  assert.equal(value.netplayInGameSelection,true,'TH09 room policy must enable native selection for players and spectators');
}
assert.equal('netplayInGameSelection' in buildMultiplayerRuntimeOptions(base,th06),false);
const spectator = buildMultiplayerRuntimeOptions({
  ...base,
  url: "ws://relay.example.test/?room=th07mp-4321&run=2&spectator=c12345678",
  player: 0,
  playerCount: 3,
  difficulty: 5,
  spectator: true,
  spectatorId: "c12345678",
  loadouts: [
    { character: 0, shot: 0 },
    { character: 1, shot: 0 },
    { character: 2, shot: 1 },
  ],
}, th07);
assert.equal(spectator.netplaySpectator, true);
assert.equal(spectator.netplaySpectatorId, "c12345678");
assert.equal(spectator.netplayPlayerCount, 3);

assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, url: "https://relay.example.test/" }, th06), /必须使用 ws:\/\/ 或 wss:\/\//);
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, url: "not-a-url" }, th06), /WebSocket URL 无效/);
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, player: 2 }, th06), /玩家槽位无效/);
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, playerCount: 4 }, th06), /玩家槽位无效/);
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, seed: 65536 }, th06), /同步种子/);
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, difficulty: 5 }, th06), /0–4/,
  "TH06 constraints must reject TH07-only Phantasm difficulty");
assert.throws(() => buildMultiplayerRuntimeOptions({
  ...base,
  loadouts: [{ character: 2, shot: 0 }, { character: 1, shot: 0 }],
}, th06), /P1 机体配置无效/, "TH06 constraints must reject TH07-only Sakuya loadouts");
const nonAB = buildMultiplayerRuntimeOptions({
  ...base,
  loadouts: [{ character: 0, shot: 2 }, { character: 0, shot: 2 }],
}, { playerCounts: [2, 3], difficulties: ["0", "1", "2", "3", "4"], loadouts: [{ character: 0, shot: 2 }] });
assert.deepEqual(nonAB.netplayLoadouts, [{ character: 0, shot: 2 }, { character: 0, shot: 2 }],
  "Runtime protocol must validate product-declared loadout pairs instead of assuming A/B shot ids");
assert.throws(() => buildMultiplayerRuntimeOptions({ ...base, loadouts: [{ character: 0, shot: 0 }] }, th06), /配置数量不足/);
assert.throws(() => buildMultiplayerRuntimeOptions({
  ...base, spectator: true, spectatorId: "short",
}, th06), /旁观者资格无效/);

console.log(JSON.stringify({
  multiplayerRuntimeOptions: "PASS",
  playerCounts: [2, 3],
  productConstraints: ["playerCounts", "difficulties", "loadouts"],
  spectator: "explicit-role",
}));

assert.equal(buildMultiplayerRuntimeOptions({...base,allowWebsocketFallback:true},th06).netplayAllowWebsocketFallback,true);
assert.equal(buildMultiplayerRuntimeOptions({...base,allowWebsocketFallback:false},th06).netplayAllowWebsocketFallback,undefined);
assert.throws(()=>buildMultiplayerRuntimeOptions({...base,allowWebsocketFallback:'true'},th06),/WebSocket/);
});
