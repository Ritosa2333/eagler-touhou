import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';

const [driver, openssl] = process.argv.slice(2);
assert(driver && openssl, 'expected stage transport driver and OpenSSL executable');
const root = resolve('native-stage-tls');
mkdirSync(root, {recursive: true});
function certificate(name, hostname) {
  const cert = join(root, `${name}.crt`), key = join(root, `${name}.key`);
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '2',
    '-subj', `/CN=${hostname}`, '-addext', `subjectAltName=DNS:${hostname}`,
    '-keyout', key, '-out', cert], {stdio: 'ignore', windowsHide: true});
  return {cert, key};
}
const valid = certificate('localhost', 'localhost');
const mismatch = certificate('wrong-host', 'example.invalid');
const cases = [
  {name: 'untrusted', server: valid, reject: true},
  {name: 'different-root', server: valid, trust: mismatch.cert, reject: true},
  {name: 'wrong-host', server: mismatch, trust: mismatch.cert, reject: true},
  {name: 'trusted-stage-lifecycle', server: valid, trust: valid.cert},
];
const results = [];
for (const test of cases) {
  const env = {...process.env};
  delete env.SSL_CERT_FILE;
  if (test.trust) env.SSL_CERT_FILE = test.trust;
  const child = spawn(driver, [test.reject ? '--tls-reject' : '--tls', test.server.cert, test.server.key],
    {env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  child.stdout.on('data', data => output += data);
  child.stderr.on('data', data => output += data);
  const [code, signal] = await once(child, 'exit');
  writeFileSync(join(root, `${test.name}.log`), output);
  assert.equal(signal, null, `${test.name}: ${output}`);
  assert.equal(code, 0, `${test.name}: ${output}`);
  assert(output.includes(test.reject ? 'TLS certificate rejected' : 'replay_bytes=2097169'), output);
  results.push({name: test.name, exitCode: code});
  console.log(`${test.name}: passed`);
}
writeFileSync(join(root, 'results.json'), JSON.stringify(results, null, 2) + '\n');
