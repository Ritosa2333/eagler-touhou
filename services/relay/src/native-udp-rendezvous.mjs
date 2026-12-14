import {randomBytes} from 'node:crypto';
import {createSocket} from 'node:dgram';
import {isIPv4} from 'node:net';

export function createNativeUdpRendezvous(endpoint, bind = '0.0.0.0', listenPort = '') {
  if (!endpoint) return null;
  const [host, portText] = endpoint.split(':');
  const port = Number(portText);
  const localPort = Number(listenPort || portText);
  if (!isIPv4(host) || !isIPv4(bind) || !/^\d+$/.test(portText ?? '') || port < 1 || port > 65535 ||
      !/^\d+$/.test(listenPort || portText) || localPort < 1 || localPort > 65535)
    throw new Error('EAGLER_NETPLAY_NATIVE_UDP_ADDRESS must be IPv4:port');
  const registrations = new Map();
  const socket = createSocket('udp4');
  let listening = false;
  socket.on('listening', () => { listening = true; });
  socket.on('error', error => {
    listening = false;
    console.error('Native UDP rendezvous:', error.message);
  });
  socket.on('message', (packet, source) => {
    if (!listening || packet.length !== 32) return;
    const token = packet.toString('ascii');
    const report = registrations.get(token);
    if (!report) return;
    registrations.delete(token);
    report(`${source.address}:${source.port}`);
  });
  socket.bind(localPort, bind);
  socket.unref();
  return {
    start(deliver) {
      if (!listening) return null;
      const mappings = Array(2);
      const tokens = [0, 1].map(() => randomBytes(16).toString('hex'));
      const close = () => { for (const token of tokens) registrations.delete(token); };
      tokens.forEach((token, seat) => registrations.set(token, address => {
        mappings[seat] = address;
        if (mappings[0] && mappings[1]) {
          close();
          deliver(mappings);
        }
      }));
      return {endpoint, tokens, close};
    },
  };
}
