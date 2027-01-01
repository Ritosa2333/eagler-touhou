import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bindRoomWait, takeNativeRoomWait, takeRoomWait} from './pc98-room-wait.mjs';

const launch = {game:'th02', launchSerial:94, netplayWaitOnInputLoss:true};
const options = () => ({
    netplayUrl:'wss://relay.test/?room=th02mp-1234&run=3&roomInstance=r&member=m&player=0',
    netplayPlayer:0, netplayPlayerCount:3,
});

test('PC-98 Web input waits count only continuous stalls in one authorized launch', () => {
    const messages = [], first = options(), second = options();
    bindRoomWait(first, launch, event => messages.push(event));
    bindRoomWait(second, {...launch, launchSerial:95}, event => messages.push(event));
    assert.equal(takeRoomWait({...first}), undefined);
    const a = takeRoomWait(first), b = takeRoomWait(second);
    assert.equal(takeRoomWait(first), undefined);
    a(true, 0);
    b(true, 7000);
    a(false, 14999);
    a(true, 15000);
    b(true, 21999);
    assert.deepEqual(messages, []);
    b(true, 22000);
    b(true, 29000);
    a(true, 30000);
    a(true, 45000);
    b(false, 46000);
    a(false, 47000);
    a(false, 48000);
    assert.deepEqual(messages, [[95,true], [94,true], [95,false], [94,false]].map(
        ([launchSerial, netplayInputWaiting]) => ({event:'runtime-info', launchSerial, netplayInputWaiting})));
});

test('preview, viewer and stale PC-98 launch callbacks cannot acquire the wait controls', () => {
    const emit = assert.fail;
    for (const patch of [{launchSerial:0}, {launchSerial:1.5}, {game:'th01'}, {netplayWaitOnInputLoss:false}]) {
        const o = options();
        bindRoomWait(o, launch, emit);
        bindRoomWait(o, {...launch, ...patch}, emit);
        assert.equal(takeRoomWait(o), undefined);
    }
    for (const patch of [{netplayPlayer:1}, {netplayPlayerCount:2}, {netplaySpectator:true},
        {multiplayerPreflight:true}, {replayViewer:true}, {netplayUrl:options().netplayUrl.replace('run=3', 'run=4')}]) {
        const o = options();
        bindRoomWait(o, launch, emit);
        Object.assign(o, patch);
        assert.equal(takeRoomWait(o), undefined);
    }
    for (const [before, after] of [['wss:',''],['run=3','run=0'],['player=0','player=1'],['member=m','member='],
        ['roomInstance=r','roomInstance='],['run=3','run=3&spectator=id'],['run=3','run=3&lobby=id']]) {
        const o = options();
        o.netplayUrl = o.netplayUrl.replace(before, after);
        bindRoomWait(o, launch, emit);
        assert.equal(takeRoomWait(o), undefined);
    }
    const native = options();
    native.netplayUrl += '&pc98Native=1';
    bindRoomWait(native, launch, emit);
    assert.equal(takeRoomWait(native), undefined);
    assert.equal(takeNativeRoomWait(native), undefined);
    const web = options();
    bindRoomWait(web, launch, emit);
    assert.equal(takeNativeRoomWait(web), undefined);
});
