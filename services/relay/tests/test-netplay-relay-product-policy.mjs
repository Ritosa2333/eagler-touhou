import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PRODUCT_GAMES, multiplayerConfigForProduct, multiplayerInputTimingPolicy } from "../../../common/contracts/product-catalog.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const relayPath = resolve(root, process.env.EAGLER_TEST_RELAY_PATH || "src/netplay-relay.mjs");
const multiplayerGames = Object.entries(PRODUCT_GAMES)
  .filter(([, product]) => !!product.multiplayer)
  .map(([game]) => game);

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(error => {
        if (error) reject(error);
        else resolvePort(address.port);
      });
    });
  });
}

function waitListening(child) {
  return new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error("relay start timeout")), 5000);
    const onData = chunk => {
      if (!String(chunk).includes("listening")) return;
      clearTimeout(timer);
      child.stdout.off("data", onData);
      resolveReady();
    };
    child.stdout.on("data", onData);
    child.once("exit", code => {
      clearTimeout(timer);
      reject(new Error(`relay exited before listen: ${code}`));
    });
  });
}

function nextJson(socket, predicate = () => true, context = "lobby response") {
  return new Promise((resolveMessage, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error(`${context} timeout`)); }, 5000);
    const onMessage = event => {
      try {
        const message = JSON.parse(String(event.data));
        if (!predicate(message)) return;
        cleanup(); resolveMessage(message);
      } catch (error) { cleanup(); reject(error); }
    };
    const onError = () => { cleanup(); reject(new Error("lobby socket failed")); };
    const onClose = () => { cleanup(); reject(new Error(`${context}: lobby socket closed`)); };
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("error", onError);
      socket.removeEventListener("close", onClose);
    };
    socket.addEventListener("message", onMessage);
    socket.addEventListener("error", onError);
    socket.addEventListener("close", onClose);
  });
}

async function openLobby(port, room, clientId, policy = '') {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/?room=${room}&lobby=${clientId}&member=m_${clientId}${policy ? '&'+policy : ''}`);
  const first = nextJson(socket);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", () => reject(new Error("lobby open failed")), { once: true });
  });
  const initial = await first;
  assert.equal(initial.type, "state", `${room}: ${JSON.stringify(initial)}`);
  assert.equal(initial.room.prankMode, false, 'prank mode stays disabled at room creation');
  const product = room.split('-')[0];
  const initialPolicy = multiplayerInputTimingPolicy(multiplayerConfigForProduct(product));
  const defaultRollback = initialPolicy.rollback;
  assert.equal(initial.room.predictionLimit, defaultRollback ? initialPolicy.predictionLimit : 0, `${room}: initial prediction policy`);
  assert.equal(initial.room.adonisMode, defaultRollback ? 0 : 1, `${room}: initial timing mode`);
  return socket;
}

async function sendAndReceive(socket, message) {
  return sendAndMatch(socket, message, response => response.type === "state" || response.type === "error");
}
async function sendAndMatch(socket,message,predicate) {
  // Keep one listener until the match: several frames may arrive in one pump.
  const response=nextJson(socket,predicate,`room=${new URL(socket.url).searchParams.get("room")} ${message.type}`);
  socket.send(JSON.stringify(message));
  return response;
}

async function verifyProduct(port, game) {
  const multiplayer = PRODUCT_GAMES[game].multiplayer;
  assert.ok(multiplayer, `${game} must declare multiplayer policy`);
  const product = `${game}mp`;
  const room = `${product}-policy${Date.now().toString(36)}`;
  const socket = await openLobby(port, room, `${product}_client`);
  try {
    const invalid = await sendAndReceive(socket, {
      type: "take-seat", seat: 0, loadout: multiplayer.loadouts.length, ready: false,
    });
    assert.equal(invalid.type, "error");
    assert.match(invalid.error, /loadout/);

    const seated = await sendAndReceive(socket, {
      type: "take-seat", seat: 0, loadout: multiplayer.loadouts.length - 1, ready: false,
    });
    assert.equal(seated.type, "state");
    assert.equal(seated.room.seats[0].loadout, multiplayer.loadouts.length - 1);

    const settings = await sendAndReceive(socket, {
      type: "settings", playerCount: multiplayer.playerCounts[0], difficulty: multiplayer.difficulties.length,
    });
    assert.equal(settings.type, "state");
    assert.equal(settings.room.difficulty, multiplayer.difficulties.length - 1);
  } finally {
    socket.close(1000);
  }
}

async function verifyTh128Difficulty(port) {
  const difficulties = ["Easy", "Normal", "Hard", "Lunatic", "Extra"];
  assert.deepEqual(multiplayerConfigForProduct("th128mp").difficulties, difficulties);

  for (const [difficulty, name] of difficulties.entries()) {
    const room = `th128mp-difficulty${difficulty}${Date.now().toString(36)}`;
    const host = await openLobby(port, room, `th128_difficulty_host_${difficulty}`);
    const guest = await openLobby(port, room, `th128_difficulty_guest_${difficulty}`);
    try {
      await sendAndMatch(host, { type: "take-seat", seat: 0, loadout: 0 }, r => !!r.room?.seats[0]);
      await sendAndMatch(guest, { type: "take-seat", seat: 1, loadout: 0 }, r => !!r.room?.seats[1]);

      // Move away from both the default Normal and the rank this room will start with.
      const previous = difficulty === 2 ? 3 : 2;
      const previousOnGuest = nextJson(guest, r => r.room?.difficulty === previous, `${name}: previous setting`);
      const previousOnHost = sendAndMatch(host, { type: "settings", playerCount: 2, difficulty: previous }, r => r.room?.difficulty === previous);
      const [previousGuest, previousHost] = await Promise.all([previousOnGuest, previousOnHost]);
      assert.equal(previousHost.room?.difficulty, previous);

      const guestSetting = nextJson(guest, r => r.type === "state" &&
        r.room.settingsVersion > previousGuest.room.settingsVersion, `${name}: guest setting`);
      const hostSetting = sendAndMatch(host, { type: "settings", playerCount: 2, difficulty }, r => r.room?.difficulty === difficulty && r.room.settingsVersion > previousHost.room.settingsVersion);
      for (const state of await Promise.all([hostSetting, guestSetting])) {
        assert.equal(state.type, "state");
        assert.equal(state.room.difficulty, difficulty, `${name}: room setting`);
      }

      await sendAndMatch(host, { type: "set-ready", ready: true }, r => r.room?.seats[0]?.ready);
      await sendAndMatch(guest, { type: "set-ready", ready: true }, r => r.room?.seats[1]?.ready);
      const guestStart = nextJson(guest, r => r.type === "start", `${name}: guest start`);
      const hostStart = sendAndMatch(host, { type: "start" }, r => r.type === "start" || r.type === "error");
      for (const started of await Promise.all([hostStart, guestStart])) {
        assert.equal(started.type, "start");
        assert.equal(started.room.difficulty, difficulty, `${name}: started run`);
      }
    } finally {
      host.close(1000);
      guest.close(1000);
    }
  }
}

async function verifyGenericRoom(port) {
  const socket = await openLobby(port, `genericpolicy${Date.now().toString(36)}`, "generic_client");
  try {
    const seated = await sendAndReceive(socket, {
      type: "take-seat", seat: 0, loadout: 5, ready: false,
    });
    assert.equal(seated.type, "state");
    assert.equal(seated.room.seats[0].loadout, 5);
    const settings = await sendAndReceive(socket, { type: "settings", playerCount: 2, difficulty: 5 });
    assert.equal(settings.type, "state");
    assert.equal(settings.room.difficulty, 5);
  } finally {
    socket.close(1000);
  }
}

async function verifyModes(port, product) {
  const capability = multiplayerConfigForProduct(product);
  const challengeSupported = capability.gameplay === "cooperative" && capability.challengeMode !== false;
  const timingPolicy = multiplayerInputTimingPolicy(capability);
  const room = `${product}-modes${Date.now().toString(36)}`;
  // Distinct cases must not race an earlier room's asynchronous close using
  // the same member identity. Each pair represents independent participants.
  const host = await openLobby(port, room, `${product}_modes_host`, 'intent=create&prankMode=1'), guest = await openLobby(port, room, `${product}_modes_guest`);
  try {
    await sendAndMatch(host, {type:'take-seat',seat:0,loadout:0}, r => r.room?.seats[0]);
    const guestLoadout = Math.min(1, capability.loadouts.length - 1);
    await sendAndMatch(guest, {type:'take-seat',seat:1,loadout:guestLoadout}, r => r.room?.seats[1]);
    await sendAndMatch(host, {type:'set-ready',ready:true}, r => r.room?.seats[0]?.ready);
    await sendAndMatch(guest, {type:'set-ready',ready:true}, r => r.room?.seats[1]?.ready);
    await sendAndMatch(guest, {type:'settings',challengeMode:true,prankMode:true}, r => r.type==='error');
    const changed = await sendAndMatch(host, {type:'settings',playerCount:2,difficulty:1,challengeMode:true,prankMode:true}, r =>
      r.room?.challengeMode === challengeSupported);
    assert.equal(changed.room.prankMode, false, 'settings cannot enable the withdrawn prank mode');
    const keepBulletsSupported = capability.challengeKeepBullets === true;
    assert.equal(changed.room.challengeKeepBullets, keepBulletsSupported ? false : undefined);
    const changeRules = {type:'settings',playerCount:2,difficulty:1};
    assert.equal(changed.room.privateSeasonItems, product === 'th16mp' ? true : undefined);
    if (product === 'th15mp') await sendAndMatch(host, {...changeRules, privateSeasonItems: true}, r => r.type === 'error');
    await sendAndMatch(guest, {...changeRules,challengeKeepBullets:true}, r => r.type==='error');
    await sendAndMatch(host, {...changeRules,challengeKeepBullets:'true'}, r => r.type==='error');
    if (keepBulletsSupported) {
      const enabled = await sendAndMatch(host, {...changeRules,challengeKeepBullets:true}, r => r.room?.challengeKeepBullets===true);
      assert.ok(enabled.room.settingsVersion>changed.room.settingsVersion);
      assert.equal(enabled.room.seats.every(seat => !seat?.ready), true);
      await sendAndMatch(host, {...changeRules,challengeMode:false}, r => r.room?.challengeMode===false && r.room.challengeKeepBullets===false);
      await sendAndMatch(host, {...changeRules,challengeMode:true}, r => r.room?.challengeMode===true && r.room.challengeKeepBullets===false);
      await sendAndMatch(host, {...changeRules,challengeKeepBullets:true}, r => r.room?.challengeKeepBullets===true);
    } else {
      await sendAndMatch(host, {...changeRules,challengeKeepBullets:true}, r => r.type==='error');
    }
    if (keepBulletsSupported || changed.room.seats.some(seat => seat && !seat.ready)) {
      assert.equal(changed.room.seats.every(seat => !seat?.ready), true);
      await sendAndMatch(host, {type:'set-ready',ready:true}, r => r.room?.seats[0]?.ready);
      await sendAndMatch(guest, {type:'set-ready',ready:true}, r => r.room?.seats[1]?.ready);
    }
    const started = await sendAndMatch(host, {type:'start', ...(!timingPolicy.rollback ? {adonisMode:1,predictionLimit:0} : {})}, r => r.type==='start');
    assert.equal(started.room.challengeMode, challengeSupported);
    assert.equal(started.room.challengeKeepBullets, keepBulletsSupported ? true : undefined);
    if (keepBulletsSupported) await sendAndMatch(host, {...changeRules,challengeKeepBullets:false}, r => r.type==='error');
    await sendAndMatch(host, {type:'settings',challengeMode:false,prankMode:false}, r => r.type==='error');
    const locked = await sendAndMatch(host, {type:'start'}, r => r.type==='state');
    assert.equal(locked.room.challengeMode, started.room.challengeMode);
    assert.equal(locked.room.challengeKeepBullets, started.room.challengeKeepBullets);
    assert.equal(locked.room.prankMode, started.room.prankMode);
  } finally { host.close(1000); guest.close(1000); }
}

async function verifyPrivateSeasonItems(port) {
  const room = 'th16mp-season' + Date.now().toString(36);
  let host = await openLobby(port, room, 'season_host', 'intent=create');
  const guest = await openLobby(port, room, 'season_guest');
  const watcher = await openLobby(port, room, 'season_watcher');
  const ready = async () => {
    await sendAndMatch(host, {type:'set-ready', ready:true}, r => r.room?.seats[0]?.ready);
    return sendAndMatch(guest, {type:'set-ready', ready:true}, r => r.room?.seats[0]?.ready && r.room.seats[1]?.ready);
  };
  try {
    await sendAndMatch(host, {type:'take-seat', seat:0, loadout:0}, r => r.room?.seats[0]);
    await sendAndMatch(guest, {type:'take-seat', seat:1, loadout:1}, r => r.room?.seats[1]);
    await sendAndMatch(watcher, {type:'spectate'}, r => r.room?.spectatorCount === 1);
    const {room: initial} = await ready();
    assert.equal(initial.privateSeasonItems, true);
    const settings = {type:'settings', playerCount:initial.playerCount, difficulty:initial.difficulty};
    await sendAndMatch(guest, {...settings, privateSeasonItems:false}, r => r.type === 'error');
    await sendAndMatch(host, {...settings, privateSeasonItems:'false'}, r => r.type === 'error');
    const changed = await sendAndMatch(host, {...settings, privateSeasonItems:false}, r => r.room?.privateSeasonItems === false);
    assert.equal(changed.room.settingsVersion, initial.settingsVersion + 1);
    assert.equal(changed.room.seats.every(seat => !seat?.ready), true);
    host = await openLobby(port, room, 'season_host', 'intent=join');
    const reconnected = await sendAndMatch(host, settings, r => r.type === 'state');
    assert.equal(reconnected.room.privateSeasonItems, false);
    await ready();
    const spectatorStart = nextJson(watcher, r => r.type === 'start');
    const started = await sendAndMatch(host, {type:'start'}, r => r.type === 'start');
    assert.equal(started.room.privateSeasonItems, false);
    assert.equal((await spectatorStart).room.privateSeasonItems, false);
    await sendAndMatch(host, {...settings, privateSeasonItems:true}, r => r.type === 'error');
  } finally {
    host.close(1000);
    guest.close(1000);
    watcher.close(1000);
  }
}

async function verifyTh08Timing(port) {
  const room=`th08mp-timing${Date.now().toString(36)}`;
  const p1=await openLobby(port,room,"th08_timing_p1");
  const p2=await openLobby(port,room,"th08_timing_p2");
  try {
    await sendAndMatch(p1,{type:"take-seat",seat:0,loadout:0,ready:false,movementMode:"touch",touchEnabled:true,mobileDevice:true},
      response=>response.room?.seats?.[0]?.clientId==="th08_timing_p1");
    const joined=await sendAndMatch(p2,{type:"take-seat",seat:1,loadout:1,ready:false,movementMode:"touch",touchEnabled:true,mobileDevice:true},
      response=>response.room?.seats?.[1]?.clientId==="th08_timing_p2");
    assert.equal(joined.room.seats[0].mobileDevice,true);
    assert.equal(joined.room.seats[1].mobileDevice,true);
    await sendAndMatch(p1,{type:"set-ready",ready:true,movementMode:"touch",touchEnabled:true,mobileDevice:true},
      response=>response.room?.seats?.[0]?.ready===true);
    await sendAndMatch(p2,{type:"set-ready",ready:true,movementMode:"touch",touchEnabled:true,mobileDevice:true},
      response=>response.room?.seats?.[1]?.ready===true);
    const started=await sendAndMatch(p1,{type:"start",inputDelay:4,predictionLimit:2},response=>response.type==="start");
    assert.equal(started.type,"start");
    assert.equal(started.room.inputDelay,0);
    assert.equal(started.room.predictionLimit,2);
  } finally { p1.close(1000);p2.close(1000); }
}
async function verifyLocalChargePriority(port){
  const room=`th09mp-charge${Date.now().toString(36)}`;
  const host=await openLobby(port,room,'charge_host'),guest=await openLobby(port,room,'charge_guest');
  try{
    const seated=await sendAndMatch(host,{type:'take-seat',seat:0,loadout:0},r=>r.room?.seats[0]);
    assert.equal(seated.room.disableLocalChargePriority,true);
    assert.equal(seated.room.reworkPoFV,false);
    await sendAndMatch(guest,{type:'take-seat',seat:1,loadout:1},r=>r.room?.seats[1]);
    for(const socket of [host,guest])await sendAndMatch(socket,{type:'set-ready',ready:true},r=>r.room?.seats[socket===host?0:1]?.ready);
    await sendAndMatch(guest,{type:'settings',disableLocalChargePriority:true},r=>r.type==='error');
    await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,disableLocalChargePriority:'true'},r=>r.type==='error');
    await sendAndMatch(guest,{type:'settings',playerCount:2,difficulty:1,reworkPoFV:true},r=>r.type==='error');
    await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,reworkPoFV:'true'},r=>r.type==='error');
    const balanced=await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,reworkPoFV:true},r=>r.room?.reworkPoFV===true);
    assert.ok(balanced.room.settingsVersion>seated.room.settingsVersion);
    assert.equal(balanced.room.seats.every(s=>!s?.ready),true);
    const changed=await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,disableLocalChargePriority:false},r=>r.room?.disableLocalChargePriority===false);
    assert.equal(changed.room.seats.every(s=>!s?.ready),true);
    const normal=await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,disableLocalChargePriority:true},r=>r.room?.disableLocalChargePriority===true);
    assert.ok(normal.room.settingsVersion>seated.room.settingsVersion);
    for(const socket of [host,guest])await sendAndMatch(socket,{type:'set-ready',ready:true},r=>r.room?.seats[socket===host?0:1]?.ready);
    const started=await sendAndMatch(host,{type:'start'},r=>r.type==='start');assert.equal(started.room.disableLocalChargePriority,true);
    assert.equal(started.room.reworkPoFV,true);
    await sendAndMatch(host,{type:'settings',playerCount:2,difficulty:1,reworkPoFV:false},r=>r.type==='error');
    await sendAndMatch(host,{type:'settings',disableLocalChargePriority:true},r=>r.type==='error');
  }finally{host.close(1000);guest.close(1000);}
  const saved=await openLobby(port,`th09mp-saved${Date.now().toString(36)}`,'charge_saved','intent=create&disableLocalChargePriority=0&reworkPoFV=1');
  try{const state=await sendAndMatch(saved,{type:'take-seat',seat:0,loadout:0},r=>r.room?.seats[0]);assert.equal(state.room.disableLocalChargePriority,false);assert.equal(state.room.reworkPoFV,true);}
  finally{saved.close(1000);}
}

async function verifyFixedRollbackInputDelay(port, product, adonisMode=0) {
  const room=`${product}-timing${Date.now().toString(36)}`;
  const p1=await openLobby(port,room,`${product}_timing_p1`);
  const p2=await openLobby(port,room,`${product}_timing_p2`);
  try {
    await sendAndMatch(p1,{type:"take-seat",seat:0,loadout:0,ready:false,movementMode:"normal",touchEnabled:false,mobileDevice:false},
      response=>response.room?.seats?.[0]?.clientId===`${product}_timing_p1`);
    await sendAndMatch(p2,{type:"take-seat",seat:1,loadout:1,ready:false,movementMode:"normal",touchEnabled:false,mobileDevice:false},
      response=>response.room?.seats?.[1]?.clientId===`${product}_timing_p2`);
    await sendAndMatch(p1,{type:"set-ready",ready:true,movementMode:"normal",touchEnabled:false,mobileDevice:false},
      response=>response.room?.seats?.[0]?.ready===true);
    await sendAndMatch(p2,{type:"set-ready",ready:true,movementMode:"normal",touchEnabled:false,mobileDevice:false},
      response=>response.room?.seats?.[1]?.ready===true);
    const unauthorized=await sendAndMatch(p2,{type:"start",adonisMode:1,inputDelay:4},response=>response.type==="error");
    assert.match(unauthorized.error,/P1/);
    for(const invalid of [{adonisMode:3,inputDelay:3},{adonisMode:1,inputDelay:10},
      ...(!["th08mp","th09mp","th10mp"].includes(product)?[{adonisMode:1,inputDelay:3}]:[])]){
      const rejected=await sendAndMatch(p1,{type:"start",...invalid},response=>response.type==="error");
      assert.match(rejected.error,/input timing/);
    }
    const inputDelay=adonisMode?9:3;
    const started=await sendAndMatch(p1,{type:"start",inputDelay,predictionLimit:2,adonisMode},response=>response.type==="start");
    const rollback=adonisMode!==1;
    assert.equal(started.room.inputDelay,rollback?0:inputDelay);
    assert.equal(started.room.adonisMode,rollback?0:adonisMode);
    assert.equal(started.room.predictionLimit,product==="th08mp"?2:8,
      `${product} must not let lobby timing override its runtime rollback policy`);
    const duplicate=await sendAndMatch(p1,{type:"start",inputDelay:1,adonisMode:2},response=>response.type==="state");
    assert.equal(duplicate.room.inputDelay,started.room.inputDelay,"live timing is immutable");
    assert.equal(duplicate.room.adonisMode,rollback?0:adonisMode,"repeated start is not a live mode switch");
  } finally { p1.close(1000);p2.close(1000); }
}

async function verifyMeasuredTiming(port,mode,reserve,automatic,rttP95Us=90000,product='th09mp') {
  const room=`${product}-measured${mode}${reserve}${+automatic}${Date.now().toString(36)}`;
  const p1=await openLobby(port,room,'measured_host'),p2=await openLobby(port,room,'measured_guest');
  try{
    await sendAndMatch(p1,{type:'take-seat',seat:0,loadout:0},r=>r.room?.seats[0]);
    await sendAndMatch(p2,{type:'take-seat',seat:1,loadout:1},r=>r.room?.seats[1]);
    await sendAndMatch(p1,{type:'set-ready',ready:true},r=>r.room?.seats[0]?.ready);
    await sendAndMatch(p2,{type:'set-ready',ready:true},r=>r.room?.seats[1]?.ready);
    for(const bad of [{inputDelayAuto:'true'},{predictionReserve:0},{predictionReserve:3}])
      await sendAndMatch(p1,{type:'start',adonisMode:mode,inputDelay:0,inputDelayAuto:automatic,predictionReserve:reserve,...bad},r=>r.type==='error');
    const start=await sendAndMatch(p1,{type:'start',adonisMode:mode,inputDelay:automatic?0:9,inputDelayAuto:automatic,predictionReserve:reserve},r=>r.type==='start');
    if(mode===2){assert.equal(start.room.adonisMode,0);assert.equal(start.room.inputDelay,0);assert.equal(start.room.inputDelayAuto,false);assert.equal(start.room.timing,null);
      await sendAndMatch(p1,{type:'timing-result',serial:start.serial,timing:{phase:'ready',automatic:true,adonisMode:2,inputDelay:1,fullDelay:3,predictionReserve:2,rttP95Us:90000,samples:119,lost:2,route:'rtc'}},r=>r.type==='error');return;}
    assert.equal(start.room.inputDelayAuto,automatic);assert.equal(start.room.predictionReserve,reserve);assert.equal(start.room.timing,null);
    const fullDelay=Math.max(1,Math.ceil(Math.floor(rttP95Us/2)*60/1000000));
    const prediction=mode===2?Math.min(reserve,fullDelay-(automatic?1:0)):0;
    const timing={phase:'ready',automatic,adonisMode:mode,inputDelay:automatic?fullDelay-prediction:9,
      fullDelay,predictionReserve:prediction,rttP95Us,samples:119,lost:2,route:'rtc'};
    await sendAndMatch(p2,{type:'timing-result',serial:start.serial,timing},r=>r.type==='error');
    await sendAndMatch(p1,{type:'timing-result',serial:start.serial+1,timing},r=>r.type==='error');
    if(mode===2&&automatic&&fullDelay<=2)
      await sendAndMatch(p1,{type:'timing-result',serial:start.serial,timing:{...timing,inputDelay:0,predictionReserve:fullDelay}},r=>r.type==='error');
    const result=await sendAndMatch(p1,{type:'timing-result',serial:start.serial,timing},r=>r.room?.timing);
    assert.deepEqual(result.room.timing,timing);assert.equal(result.room.inputDelay,timing.inputDelay);
    const repeat=await sendAndMatch(p1,{type:'timing-result',serial:start.serial,timing},r=>r.room?.timing);
    assert.deepEqual(repeat.room.timing,timing);
    await sendAndMatch(p1,{type:'timing-result',serial:start.serial,timing:{...timing,rttP95Us:rttP95Us+1000}},r=>r.type==='error');
    const immutable=await sendAndMatch(p1,{type:'start',adonisMode:mode,inputDelayAuto:!automatic,inputDelay:0},r=>r.type==='state');
    assert.deepEqual(immutable.room.timing,timing);
  }finally{p1.close(1000);p2.close(1000);}
}

async function verifyRelayOnlyBarrier(port) {
  const sockets = [];
  const room = `fallback${Date.now().toString(36)}`;
  function peer(player, players) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?room=${room}&run=1&player=${player}&players=${players}`);
    sockets.push(socket);
    return socket;
  }
  function route(socket) {
    return new Promise((resolveRoute, reject) => {
      const timer = setTimeout(() => reject(new Error('relay-only route timeout')), 5000);
      socket.addEventListener('message', event => {
        const message = JSON.parse(String(event.data));
        if (message.type === 'route') { clearTimeout(timer); resolveRoute(message.mode); }
      });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('relay-only socket failed')); }, { once: true });
    });
  }
  try {
    const first = peer(0, 2), firstRoute = route(first);
    const second = peer(1, 2), secondRoute = route(second);
    assert.deepEqual(await Promise.all([firstRoute, secondRoute]), ['relay', 'relay']);
    const invalid = peer(2, 3);
    const closed = await new Promise((resolveClose, reject) => {
      const timer = setTimeout(() => reject(new Error('mixed player count was admitted')), 5000);
      invalid.addEventListener('close', event => { clearTimeout(timer); resolveClose(event); }, { once: true });
    });
    assert.equal(closed.code, 1008);
    assert.match(closed.reason, /player count mismatch/);
    assert.equal(first.readyState, WebSocket.OPEN);
    assert.equal(second.readyState, WebSocket.OPEN);
  } finally { for (const socket of sockets) socket.close(); }
}

// Unrelated and matching frames can be dispatched before an await resumes.
const burstSocket = new EventTarget();
const burstResponse = nextJson(burstSocket, message => message.ready === true);
for (const ready of [false, true]) {
  const event = new Event("message");
  event.data = JSON.stringify({ type: "state", ready });
  burstSocket.dispatchEvent(event);
}
assert.equal((await burstResponse).ready, true);
const closedSocket = new EventTarget();
const closedResponse = nextJson(closedSocket);
closedSocket.dispatchEvent(new Event("close"));
await assert.rejects(closedResponse, /socket closed/);

async function verifyRtcDisconnectSignal(port) {
  const sockets=[];
  try {
    const room=`th10mp-disconnect${Date.now().toString(36)}`;
    for(let player=0;player<3;player++) {
      const socket=new WebSocket(`ws://127.0.0.1:${port}/?room=${room}&run=1&player=${player}&players=3&signal=1`);
      sockets.push(socket);await nextJson(socket,message=>message.type==='peers');
    }
    const routes=sockets.map(socket=>nextJson(socket,message=>message.type==='route'));
    for(const socket of sockets)socket.send(JSON.stringify({type:'rtc-ready'}));
    assert.deepEqual((await Promise.all(routes)).map(message=>message.mode),['rtc','rtc','rtc']);
    const notifications=sockets.slice(1).map(socket=>nextJson(socket,message=>message.type==='peer-disconnected'));
    sockets[0].send(JSON.stringify({type:'peer-disconnected',from:2}));
    assert.deepEqual((await Promise.all(notifications)).map(message=>message.from),[0,0],'The server derives the ended participant from its admitted socket');
  } finally {for(const socket of sockets)socket.close(1000);}
}

const port = await freePort();
const relayEnv = {
  ...process.env,
  EAGLER_NETPLAY_RELAY_HOST: "127.0.0.1",
  EAGLER_NETPLAY_RELAY_PORT: String(port),
  EAGLER_NETPLAY_STUN_URLS: "",
  EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK: "1",
  // This suite intentionally creates many distinct product rooms on one IP.
  EAGLER_NETPLAY_MAX_ROOMS_PER_IP: "100",
  EAGLER_NETPLAY_ROOM_LOOKUPS_PER_MINUTE: "100",
  EAGLER_NETPLAY_CONNECTIONS_PER_MINUTE: "300",
};
for (const legacy of ["TH07_RELAY_HOST", "TH07_RELAY_PORT", "TH07_STUN_URLS"])
  delete relayEnv[legacy];
const relay = spawn(process.execPath, [relayPath], {
  cwd: root,
  env: relayEnv,
  stdio: ["ignore", "pipe", "pipe"],
});

try {
  await waitListening(relay);
  for (const game of multiplayerGames) await verifyProduct(port, game);
  for (const game of multiplayerGames) await verifyModes(port, `${game}mp`);
  await verifyTh128Difficulty(port);
  // TH075 sends measured-startup fields in both pure delay and direct rollback.
  // Its missing catalog entry previously made these valid envelopes look generic.
  for (const mode of [0, 1]) {
    const room=`th075mp-start${mode}${Date.now().toString(36)}`;
    const host=await openLobby(port,room,`th075_host_${mode}`);
    const guest=await openLobby(port,room,`th075_guest_${mode}`);
    try {
      await sendAndMatch(host,{type:'take-seat',seat:0,loadout:0},r=>r.room?.seats[0]);
      await sendAndMatch(guest,{type:'take-seat',seat:1,loadout:9},r=>r.room?.seats[1]);
      await sendAndMatch(host,{type:'set-ready',ready:true},r=>r.room?.seats[0]?.ready);
      await sendAndMatch(guest,{type:'set-ready',ready:true},r=>r.room?.seats[1]?.ready);
      const response=await sendAndMatch(host,{type:'start',adonisMode:mode,inputDelay:mode?4:0,
        inputDelayAuto:false,predictionReserve:2,predictionLimit:8},r=>r.type==='start'||r.type==='error');
      assert.equal(response.type,'start',JSON.stringify(response));
      assert.equal(response.room.adonisMode,mode);
      assert.equal(response.room.inputDelay,mode?4:0);
    } finally {host.close(1000);guest.close(1000);}
  }
  await verifyGenericRoom(port);
  await verifyRelayOnlyBarrier(port);
  await verifyRtcDisconnectSignal(port);
  await verifyTh08Timing(port);
  await verifyLocalChargePriority(port);
  await verifyPrivateSeasonItems(port);
  await verifyFixedRollbackInputDelay(port,"th08mp",1);
  await verifyFixedRollbackInputDelay(port,"th08mp",2);
  await verifyFixedRollbackInputDelay(port,"th09mp");
  await verifyFixedRollbackInputDelay(port,"th09mp",1);
  await verifyFixedRollbackInputDelay(port,"th09mp",2);
  await verifyFixedRollbackInputDelay(port,"th10mp");
  await verifyFixedRollbackInputDelay(port,"th10mp",1);
  await verifyFixedRollbackInputDelay(port,"th10mp",2);
  for(const mode of [1,2])for(const reserve of [1,2])for(const auto of [false,true])await verifyMeasuredTiming(port,mode,reserve,auto);
  for(const rtt of [32000,60000,120000])await verifyMeasuredTiming(port,2,2,true,rtt);
  for(const product of ['th08mp','th10mp'])for(const mode of [1,2])for(const auto of [false,true])
    await verifyMeasuredTiming(port,mode,2,auto,90000,product);
} finally {
  relay.kill();
}

console.log(JSON.stringify({
  netplayRelayProductPolicy: "PASS",
  products: multiplayerGames.map(game => `${game}mp`),
  policyOwner: "product-catalog",
  genericRooms: "product-neutral",
  configuration: "EAGLER_NETPLAY_*",
}));
