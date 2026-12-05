import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createNat4CandidateExchange} from '../src/nat4-candidates.mjs';

const addresses = ['192.0.2.1', '198.51.100.2'];
const messages = [];
const exchange = createNat4CandidateExchange(addresses, new Map([[addresses[0],0], [addresses[1],1]]),
  (seat, signal) => messages.push({seat, ...signal}));
const mapping = port => ({candidate:`candidate:42 1 UDP 1 ${addresses[1]} ${port} typ srflx`, sdpMid:'0'});
const predicted = () => messages.filter(message => message.candidate?.candidate.includes('next'));
try {
  exchange.send(0, {description:{type:'offer',sdp:'v=0\r\na=end-of-candidates\r\n'}});
  exchange.send(0, {candidate:{...mapping(34000),candidate:mapping(34000).candidate.replace(addresses[1],addresses[0])}});
  exchange.send(1, {candidate:mapping(34000)});
  await delay(3100);
  assert.equal(predicted().length,0, 'A slow answer must arrive before predictions are signaled');
  exchange.send(1, {description:{type:'answer',sdp:'v=0\r\na=end-of-candidates\r\n'}});
  assert.equal(messages.filter(message => message.description?.sdp.includes('end-of-candidates')).length,0);
  assert.deepEqual(predicted().map(message => Number(message.candidate.candidate.split(' ')[5])),[34001,34002,34003]);
  exchange.send(1, {candidate:mapping(34000)});
  assert.equal(predicted().length,3, 'Repeated observations do not repeat predictions');
  exchange.send(1, {candidate:mapping(34002)});
  assert.deepEqual(predicted().map(message => Number(message.candidate.candidate.split(' ')[5])),[34001,34002,34003,34004,34005]);
  for (let port=35000;port<35100;++port) exchange.send(1,{candidate:mapping(port)});
  assert.equal(predicted().length,32, 'A peer cannot make the helper scan unbounded ports');
  exchange.close();
  exchange.send(1,{candidate:mapping(36000)});
  assert.equal(predicted().length,32);
  assert.ok(messages.at(-1).candidate.candidate.includes('36000'), 'Ordinary signaling continues after prediction closes');
} finally {exchange.close();}

const expiredMessages = [];
const expired = createNat4CandidateExchange(addresses,new Map([[addresses[1],1]]),
  (seat,signal)=>expiredMessages.push(signal));
try {
  expired.send(0,{description:{type:'offer',sdp:'v=0\r\n'}});
  expired.send(1,{candidate:mapping(34000)});
  await delay(12100);
  expired.send(1,{description:{type:'answer',sdp:'v=0\r\na=end-of-candidates\r\n'}});
  assert.equal(expiredMessages.filter(signal=>signal.candidate?.candidate.includes('next')).length,0);
  assert.match(expiredMessages.at(-1).description.sdp,/end-of-candidates/);
} finally {expired.close();}
