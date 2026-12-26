#!/usr/bin/env python3
"""Export exactly the eligible TURN nodes to the private Relay sync channel."""
import json
import pathlib
import sys


def publication(config, state):
    nodes = {n['id']: n for n in config['nodes'] if n.get('enabled', True)}
    if set(nodes) != set(state['health']):
        raise ValueError('TURN inventory changed; wait for a new evaluation')
    pool = [dict(id=key, urls=nodes[key]['urls'], sharedSecret=nodes[key]['secret'])
            for key in state['eligible']]
    return dict(schema='eagler/turn-selection/2', evaluatedAt=state['evaluatedAt'],
                tlsDefault=state['tlsDefault'], nodes=pool)


def export(config_path):
    import fcntl

    config = json.loads(pathlib.Path(config_path).read_text())
    with open(config['selectionState'] + '.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_SH)
        state = json.loads(pathlib.Path(config['selectionState']).read_text())
        return publication(config, state)


if __name__ == '__main__':
    config_path = sys.argv[1] if len(sys.argv) > 1 else '/etc/eagler-turn-monitor/selection-config.json'
    print(json.dumps(export(config_path)))
