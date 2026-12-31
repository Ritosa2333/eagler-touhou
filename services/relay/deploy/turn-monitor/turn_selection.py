#!/usr/bin/env python3
"""Evaluate TURN eligibility and publish a credential-free status snapshot."""
import datetime
import ipaddress
import json
import pathlib
import sys
import time


def normal(row):
    return (row['status'] == 'healthy' and row['complete'] and row['lossPercent'] <= 1
            and row['sendDropped'] == 0)


def good(row):
    return normal(row) and row['goodRounds'] >= 3


def bad(row):
    return row['status'] in ('observing', 'degraded')


def suspect_probes(rows):
    # A single witness must see both the suspect and at least two working
    # destinations that contradict it. Reciprocal loss alone is ambiguous.
    failures, controls = {}, {}
    for row in rows:
        if bad(row):
            failures.setdefault(row['source'], set()).add(row['target'])
        elif good(row):
            controls.setdefault(row['source'], set()).add(row['target'])
    return {source for witness, targets in failures.items() for source in targets
            if len(failures.get(source, set()) & controls.get(witness, set())) >= 2}


def health(node, rows):
    samples = [p for p in rows if p['target'] == node]
    failures = [p for p in samples if bad(p)]
    if len({p['source'] for p in failures}) >= 2 and any(p['status'] == 'degraded' for p in failures):
        return 'degraded'
    if any(good(p) for p in samples):
        return 'unknown' if failures else 'healthy'
    # Only attribute a single-source failure to the destination if the same
    # probe can reach a different active node.
    for p in failures:
        if (p['status'] == 'degraded' or (p['complete'] and p['lossPercent'] >= 5)) and any(
                q['source'] == p['source'] and q['target'] != node and normal(q) for q in rows):
            return 'degraded'
    return 'unknown'


def evaluate(nodes, paths, capacity, current_tls):
    fresh = [p for p in paths if p['source'] in nodes and p['target'] in nodes and p['source'] != p['target']
             and 0 <= p['ageSeconds'] < 900 and p['status'] != 'stale']
    suspect = suspect_probes(fresh)
    trusted = [p for p in fresh if p['source'] not in suspect]
    states = {node: 'saturated' if capacity.get(node, {}).get('overloaded') else health(node, trusted)
              for node in nodes}
    eligible = sorted(node for node in nodes if states[node] in ('healthy', 'unknown'))
    # Only the TLS bridge needs a single target. Avoid reloads at equal health.
    tls = min(eligible, key=lambda n: (states[n] != 'healthy', n != current_tls), default=None)
    return dict(health=states, eligible=eligible, tlsDefault=tls, suspectProbes=sorted(suspect))


def status(nodes, matrix, state):
    reports = {r['source']: r for r in matrix['reports']}
    missing = {error['source'] for error in matrix.get('collectionErrors', [])}
    metadata = []
    for key, node in nodes.items():
        label = key
        if node.get('region'):
            host = node['urls'][0].split(':')[1]
            label = node['region'] + ' ' + str(ipaddress.IPv4Address(host)).split('.')[0]
        probe = reports.get(key)
        trust = None
        if key in missing:
            trust = 'missing'
        elif probe:
            age = (datetime.datetime.fromisoformat(matrix['updatedAt'])
                   - datetime.datetime.fromisoformat(probe['timestamp'])).total_seconds()
            trust = ('stale' if not 0 <= age < 900 else
                     'suspect' if key in state['suspectProbes'] else 'trusted')
        load = state['capacity'].get(key, {})
        metadata.append(dict(id=key, label=label, health=state['health'][key],
                             eligible=key in state['eligible'], probe=trust,
                             egressMbps=load.get('egressMbps'), utilization=load.get('utilization'),
                             capacityUpdatedAt=load.get('updatedAt')))
    paths = []
    for row in matrix['paths']:
        if row['source'] not in nodes or row['target'] not in nodes or row['source'] == row['target']:
            continue
        item = {k: row.get(k) for k in (
            'source', 'target', 'ageSeconds', 'complete', 'sent', 'received', 'lost',
            'lossPercent', 'sendDropped', 'averageDelayMs', 'averageJitterMs', 'status')}
        if not 0 <= row['ageSeconds'] < 900:
            item['status'] = 'stale'
        paths.append(dict(item, sampledAt=reports[row['source']]['timestamp']))
    return dict(schema='eagler/turn-status/1', updatedAt=matrix['updatedAt'],
                evaluatedAt=state['evaluatedAt'], nodes=metadata, paths=paths)


def atomic_json(path, value):
    temporary = path.with_suffix('.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(path)


def select(config):
    matrix = json.loads(pathlib.Path(config['summary']).read_text())
    now = time.time()
    updated = datetime.datetime.fromisoformat(matrix['updatedAt']).timestamp()
    if not -30 <= now - updated <= 180:
        raise RuntimeError('Quality matrix is stale; retain current TURN pool')
    state_path = pathlib.Path(config['selectionState'])
    old = json.loads(state_path.read_text()) if state_path.exists() else {}
    capacity = {}
    if config.get('capacityState'):
        try:
            capacity = json.loads(pathlib.Path(config['capacityState']).read_text())
        except (OSError, ValueError):
            capacity = old.get('capacity', {})
    nodes = {n['id']: n for n in config['nodes'] if n.get('enabled', True)}
    state = evaluate(nodes, matrix['paths'], capacity, old.get('tlsDefault'))
    state.update(evaluatedAt=now, capacity={k: v for k, v in capacity.items() if k in nodes})
    snapshot = status(nodes, matrix, state)
    atomic_json(state_path, state)
    atomic_json(state_path.with_name('turn-status.json'), snapshot)
    print(json.dumps({k: v for k, v in state.items() if k != 'capacity'}))


if __name__ == '__main__':
    import fcntl

    config = json.loads(pathlib.Path(sys.argv[1]).read_text())
    with pathlib.Path(config['selectionState'] + '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        select(config)
