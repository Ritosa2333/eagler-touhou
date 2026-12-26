#!/usr/bin/env python3
"""Apply a private TURN selection to the TLS bridge and Relay configuration."""
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time


def atomic(path, data):
    path = pathlib.Path(path)
    fd, temporary = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def encoded(value):
    return (json.dumps(value, separators=(',', ':')) + '\n').encode()


def validate(value, config, now):
    if value.get('schema') != 'eagler/turn-selection/2':
        raise ValueError('Unknown TURN selection schema')
    if not -30 <= now - value['evaluatedAt'] <= config.get('maxAgeSeconds', 180):
        raise ValueError('TURN selection is stale')
    nodes = value['nodes']
    if not isinstance(nodes, list) or len(nodes) > 4:
        raise ValueError('Invalid TURN pool size')
    seen = set()
    active = []
    target = None
    for entry in nodes:
        key = entry['id']
        allowed = config['nodes'].get(key)
        if not allowed or entry['urls'] != allowed['urls']:
            raise ValueError('Unexpected TURN node or addresses')
        urls = list(entry['urls'])
        if key == value['tlsDefault']:
            target = allowed['target']
            urls.append(config['tlsUrl'])
        secret = entry['sharedSecret']
        if (not 1 <= len(urls) <= 8 or seen.intersection(urls)
                or any(not re.fullmatch(r'turns?:[^\s]+', url) for url in urls)
                or not isinstance(secret, str) or not 1 <= len(secret) <= 4096):
            raise ValueError('Invalid TURN pool entry')
        seen.update(urls)
        active.append(dict(urls=urls, sharedSecret=secret))
    if (nodes and not target) or (not nodes and value['tlsDefault'] is not None):
        raise ValueError('TLS default must belong to the pool')
    if config.get('requireTlsTarget') and value.get('tlsTarget') != target:
        raise ValueError('TLS target has not been published with selection')
    return target, {'nodes': active}


def fetch(config):
    target = pathlib.Path(config['downloadFile']) if config.get('downloadFile') else None
    command = [arg.replace('{download}', str(target)) for arg in config['fetchCommand']]
    result = subprocess.run(command, capture_output=True, timeout=20)
    if result.returncode:
        # SSH/rsync diagnostics may contain paths, never echo the secret payload.
        raise RuntimeError('Selection fetch failed with exit ' + str(result.returncode))
    data = target.read_bytes() if target else result.stdout
    if len(data) > 16384:
        raise ValueError('TURN selection exceeds size limit')
    return json.loads(data)


def apply(value, config, run=subprocess.run, clock=time.time):
    now = clock()
    target, active = validate(value, config, now)
    active_path = pathlib.Path(config['activeConfig'])
    previous = json.loads(active_path.read_text()) if active_path.exists() else None
    state_path = pathlib.Path(config['stateFile'])
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    if value['evaluatedAt'] < state.get('evaluatedAt', 0):
        raise ValueError('TURN selection moved backwards')
    bridge = config.get('tlsBridge')
    bridge_changed = False
    if bridge and target:
        path = pathlib.Path(bridge['config'])
        before = path.read_bytes()
        text, count = re.subn(r'(?m)^\s*proxy_pass [^\r\n]+;$',
                              '        proxy_pass ' + target + ';', before.decode())
        if count != 1:
            raise ValueError('Expected exactly one TURN TLS target')
        if text.encode() != before:
            atomic(path, text.encode())
            try:
                run(['systemctl', 'reload', bridge['unit']], check=True, capture_output=True, timeout=10)
            except Exception:
                atomic(path, before)
                run(['systemctl', 'reload', bridge['unit']], check=False, capture_output=True, timeout=10)
                raise RuntimeError('TLS reload failed; retained previous TURN selection')
            bridge_changed = True
    if previous != active:
        atomic(active_path, encoded(active))
    if config.get('exportFile'):
        import fcntl
        exported = {**value, 'tlsTarget': target}
        # Share the publication lock with the static site exporter.
        with open(config['exportLock'], 'a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            atomic(config['exportFile'], encoded(exported))
    state = {'tlsDefault': value['tlsDefault'], 'evaluatedAt': value['evaluatedAt'],
             'lastSuccess': now, 'tlsTarget': target,
             'configurationHash': hashlib.sha256(encoded(active)).hexdigest()}
    atomic(state_path, encoded(state))
    return {'poolSize': len(value['nodes']), 'ageSeconds': round(now - value['evaluatedAt'], 1),
            'configurationChanged': previous != active, 'tlsReloaded': bridge_changed}


def main():
    import fcntl
    config = json.loads(pathlib.Path(sys.argv[1]).read_text())
    with open(config['lockFile'], 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        value = fetch(config)
        if '--validate-only' in sys.argv:
            validate(value, config, time.time())
            print(json.dumps({'tlsDefault': value['tlsDefault'], 'valid': True}))
        else:
            print(json.dumps(apply(value, config)))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # Keep exception text independent of private configuration values.
        print('TURN selection sync failed: ' + type(error).__name__, file=sys.stderr)
        sys.exit(1)
