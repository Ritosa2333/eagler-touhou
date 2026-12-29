const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {setTimeout: wait} = require('node:timers/promises');
const serviceRoot = path.resolve(process.env.EAGLER_RELAY_ROOT || path.join(__dirname, '../../services/relay'));

function requireDirectoryEnv(name, description) {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} must point to ${description}`);
  const root = path.resolve(raw);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`${name} is not a directory: ${root}`);
  }
  return root;
}

function requireHostFile(relativePath, description) {
  const servicePath = relativePath === 'server/render-coturn-config.cjs'
    ? path.join(serviceRoot, '../turn/render-coturn-config.cjs')
    : relativePath.startsWith('server/') ? path.join(serviceRoot, 'src', relativePath.slice(7)) : null;
  if (servicePath && fs.existsSync(servicePath)) return servicePath;
  if (servicePath && process.env.EAGLER_RELAY_ROOT) throw new Error(`Independent service is missing ${description}: ${servicePath}`);
  const root = requireDirectoryEnv(
    'TH_EAGLER_HOST_ROOT',
    'an eagler-touhou checkout with its Host integration files',
  );
  const target = path.join(root, ...relativePath.split('/'));
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error(`TH_EAGLER_HOST_ROOT is missing ${description} (${relativePath}): ${root}`);
  }
  return target;
}

function requireHostNodeModule(moduleName) {
  if (fs.existsSync(path.join(serviceRoot, 'src/netplay-relay.mjs'))) {
    const resolved = require.resolve(moduleName, {paths: [serviceRoot]});
    const relative = path.relative(serviceRoot, resolved);
    if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`Relay module resolved outside its service: ${resolved}`);
    return require(resolved);
  }
  const root = requireDirectoryEnv(
    'TH_EAGLER_HOST_ROOT',
    'an eagler-touhou checkout with its Node dependencies installed',
  );
  let resolved;
  try { resolved = require.resolve(moduleName, { paths: [root] }); }
  catch (error) {
    throw new Error(`Unable to resolve Host Node module ${moduleName} from ${root}. Install the Host Node dependencies first. Original error: ${error.message}`);
  }
  const relative = path.relative(root, resolved);
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Host Node module ${moduleName} resolved outside TH_EAGLER_HOST_ROOT: ${resolved}`);
  }
  return require(resolved);
}

async function startRelay(t, options = {}) {
  const file = requireHostFile('server/netplay-relay.mjs', 'netplay relay');
  const relay = spawn(process.execPath, [file], {
    env: {PATH: process.env.PATH, EAGLER_NETPLAY_PUBLIC_NICKNAMES: '0', ...options,
      EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1', EAGLER_NETPLAY_RELAY_PORT: '0'},
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let log = '', error;
  relay.once('error', cause => { error = cause; });
  for (const stream of [relay.stdout, relay.stderr]) stream.on('data', text => { log += text; });
  t.after(() => relay.kill());
  async function until(check, description) {
    const end = Date.now() + 5500;
    for (;;) {
      if (error) throw error;
      const result = check();
      if (result) return result;
      if (relay.exitCode !== null || relay.signalCode || Date.now() >= end) {
        throw new Error(description + '\n' + log);
      }
      await wait(10);
    }
  }
  const address = await until(() => /listening (ws:\/\/127\.0\.0\.1:\d+)\s/.exec(log)?.[1], 'Relay startup');
  return {address, until};
}

module.exports = { requireDirectoryEnv, requireHostFile, requireHostNodeModule, startRelay };
