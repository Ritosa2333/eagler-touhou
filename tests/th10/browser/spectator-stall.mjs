// ROOM_RUNTIME_SPECTATOR_STALL=1 in the real room retention test.
// Only the spectator's relay socket goes through this local TCP forwarder.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {connect, createServer} from 'node:net';

export async function openSpectatorLink(port) {
  let socket, connections = 0;
  const server = createServer(viewer => {
    ++connections;
    socket = viewer;
    const relay = connect(Number(port), '127.0.0.1');
    for (const [a, b] of [[viewer, relay], [relay, viewer]]) {
      a.on('error', () => a.destroy());
      a.on('close', () => b.destroy());
      a.pipe(b);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    port:server.address().port,
    close() { socket?.destroy(); server.close(); },
    async leaveDuringLiveSeek(page) {
      // The caller immediately returns to the title while Live is rebuilding.
      // A new visit has its own playback cursor, even in the same match.
      await page.evaluate(async () => {
        const p = events.findLast(e => e.epoch === 3 && e.spectatorPlayback).spectatorPlayback;
        if (p.following || p.seeking) throw Error('New spectator visit inherited Live');
        await rpc(2, 'spectator-playback', {run:p.run, action:'live'});
      });
      await page.waitForFunction(() =>
        events.findLast(e => e.epoch === 3 && e.spectatorPlayback)?.spectatorPlayback.seeking);
    },
    async exercise(page, wait) {
      const read = () => page.evaluate(() => {
        const [host, guest, viewer] = [0, 1, 2].map(i => document.getElementById('p'+i).contentWindow);
        const p = events.findLast(e => e.epoch === 3 && e.spectatorPlayback).spectatorPlayback;
        return {frames:[host, guest].map(f => f.__eaglerNetplayLanConfirmed),
          failed:[host, guest, viewer].some(f => f.__eaglerNetplayFailed),
          retry:viewer.__eaglerPeerTransport?.reconnectAttempt, run:p.run, received:p.received,
          position:p.position, edge:p.edge, ended:p.ended, following:p.following, paused:p.paused, seeking:p.seeking};
      });
      const before = await read();
      const catchUp = async previous => {
        let state;
        await wait(async () => {
          state = await read();
          assert(!state.failed && !state.ended && state.run === before.run, JSON.stringify(state));
          return connections === 2 && state.retry === 1 && state.frames.every((v, i) => v > previous.frames[i]) &&
            state.received > previous.frames[0]+15 && state.following && !state.paused &&
            !state.seeking && state.position >= state.edge-5 && state.position <= state.edge;
        }, 'spectator reaches the current buffered live edge');
        return state;
      };
      assert.equal(connections, 1);
      socket.destroy();
      const reconnected = await catchUp(before);
      assert(reconnected.position > 30);
      // Simulate backpressure at the real publish boundary. Keep the stall
      // well inside the host's 256-frame confirmed-input history.
      const host = page.frames().find(f => f.url().includes('runtimeEpoch=1'));
      await host.evaluate(() => {
        const peer = __eaglerPeerTransport;
        if (peer.localPlayer !== 0 || peer.route !== 'rtc' || peer.relay?.readyState !== WebSocket.OPEN)
          throw Error('Expected the RTC host with an active spectator upload');
        window.blockedUpload = peer.relay;
        window.blockedAttempts = 0;
        Object.defineProperty(peer.relay, 'bufferedAmount', {
          configurable:true, get() { ++window.blockedAttempts; return 65536; }
        });
      });
      let blocked;
      try {
        await wait(async () => {
          blocked = await read();
          return blocked.frames.every((frame, i) => frame >= reconnected.frames[i]+90);
        }, 'players advance while spectator publication stalls');
      } finally {
        const attempts = await host.evaluate(() => {
          delete window.blockedUpload.bufferedAmount;
          return window.blockedAttempts;
        });
        assert(attempts > 0, 'the uploader observed backpressure');
      }
      assert(blocked.frames[0] - blocked.received >= 45 && !blocked.failed);
      const resumed = await catchUp(blocked);
      assert.equal(connections, 2);
      console.log('TH10 live recovery', JSON.stringify({before, reconnected, blocked, resumed}));
      return {before, reconnected, blocked, resumed};
    }
  };
}
