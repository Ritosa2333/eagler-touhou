import assert from 'node:assert/strict';
import {test} from 'vitest';
import {createPlaybackWakeLock, playbackKeepsScreenAwake} from '../../app/services/playback-wake-lock.ts';

const playing = {phase:'running', launched:true, error:null, spectator:false, runtimeInfo:{}};
const viewer = {playerOpen:true, replayViewer:false, th09NetworkOverlayOpen:false};
const replay = {path:'/replay/test.rpy', paused:false, ended:false, seeking:false};
const live = {paused:false, ended:false, seeking:false, position:80, edge:100};

test('only visible playback surfaces opt into a wake lock, including native live spectators without a timeline', () => {
  const watching = (options, runtime, timeline = null) => playbackKeepsScreenAwake({...viewer,...options,runtime},timeline);
  assert.equal(watching({}, playing), false, 'a playing participant is not a viewer');
  assert.equal(watching({}, {...playing,spectator:true}), true, 'native spectator with no timeline report');
  assert.equal(watching({playerOpen:false}, {...playing,spectator:true}), false);
  assert.equal(watching({th09NetworkOverlayOpen:true}, {...playing,spectator:true}), false);
  assert.equal(watching({}, {...playing,spectator:true,phase:'prepared'}), false);
  assert.equal(watching({}, {...playing,spectator:true,error:'disconnected'}), false);
  assert.equal(watching({}, {...playing,spectator:true,runtimeInfo:{spectatorMenu:true}}), false);
  assert.equal(watching({replayViewer:true}, playing), false, 'replay file manager with no active replay');
  for (const [flags, expected] of [[{},true],[{paused:true},false],[{ended:true},false],[{paused:true,seeking:true},true]]) {
    assert.equal(watching({replayViewer:true}, {...playing,runtimeInfo:{playback:{...replay,...flags}}}), expected);
  }
  for (const [flags, expected] of [[{},true],[{paused:true},false],[{ended:true},true],
    [{ended:true,position:100},false],[{position:100},true],[{paused:true,seeking:true},true]]) {
    assert.equal(watching({}, {...playing,spectator:true},{...live,...flags}), expected);
  }
});

const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const document = Object.assign(new EventTarget(), {visibilityState:'visible'});
  const requests = [];
  const wakeLock = createPlaybackWakeLock(document, {request(type) {
    assert.equal(type,'screen');
    return new Promise((resolve,reject) => requests.push({resolve,reject}));
  }});
  const visibility = value => {document.visibilityState=value;document.dispatchEvent(new Event('visibilitychange'));};
  const grant = request => {
    const lock={released:false,releases:0,async release(){this.released=true;this.releases++;}};
    request.resolve(lock);
    return lock;
  };
  return {wakeLock, requests, visibility, grant};
}

test('watching keeps one lock, releases on hide or stop, and reacquires on return', async () => {
  const {wakeLock, requests, grant, visibility} = fixture();
  wakeLock.setWatching(true);
  wakeLock.setWatching(true);
  assert.equal(requests.length,1);
  const first=grant(requests[0]);
  await settle();
  visibility('hidden');
  assert.equal(first.releases,1);
  assert.equal(requests.length,1);
  visibility('visible');
  const second=grant(requests[1]);
  await settle();
  wakeLock.setWatching(false);
  assert.equal(second.releases,1);
  visibility('hidden');visibility('visible');
  assert.equal(requests.length,2);
  wakeLock.dispose();
});

test('late locks are released after visibility changes or session disposal without retry loops on denial', async () => {
  const {wakeLock, requests, grant, visibility} = fixture();
  wakeLock.setWatching(true);
  visibility('hidden');visibility('visible');
  const stale=grant(requests[0]);
  await settle();
  assert.equal(stale.releases,1);
  assert.equal(requests.length,2);
  requests[1].reject(new Error('screen lock denied'));
  await settle();
  assert.equal(requests.length,2);
  visibility('hidden');visibility('visible');
  assert.equal(requests.length,3);
  wakeLock.dispose();
  const afterDispose=grant(requests[2]);
  await settle();
  assert.equal(afterDispose.releases,1);
  visibility('hidden');visibility('visible');
  assert.equal(requests.length,3);
});

test('unavailable Wake Lock API leaves playback unaffected', () => {
  const owner=createPlaybackWakeLock(new EventTarget());
  owner.setWatching(true);
  owner.dispose();
});
