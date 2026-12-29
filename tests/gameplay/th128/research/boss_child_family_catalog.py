import hashlib
import json
from collections import Counter, defaultdict

from th128_data import ROOT
CATALOG = ROOT / 'local' / 'catalog.json'
OUTPUT = ROOT / 'local' / 'research' / 'boss-child-family-catalog.json'
SPAWN_OPS = {88, 90, 91, 92, 95, 96, 97}
CLONE_PARENT = 197
CLONE_PARENT_OPS = {1, 4, 51, 64, 88, 111}
CLONE_CHILD_OPS = [
    {1, 3, 9, 23, 48, 50, 52, 58, 60, 65, 66, 68, 111},
    {1, 3, 9, 23, 49, 50, 51, 52, 58, 60, 66, 67, 68, 111},
    {1, 3, 9, 23, 49, 50, 51, 52, 58, 60, 66, 67, 68, 111},
]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def words(command):
    raw = bytes.fromhex(command.get('raw', ''))
    return [int.from_bytes(raw[index:index + 4], 'little') for index in range(0, len(raw), 4)]


def signed(value):
    return value - (1 << 32) if value & 0x80000000 else value


def as_float(value):
    return struct_float(value)


def struct_float(value):
    import struct
    return struct.unpack('<f', value.to_bytes(4, 'little'))[0]


def spawn_record(parent, command):
    payload = words(command)
    opcode = command['opcode']
    target = payload[0] if payload else None
    mask = command.get('mask', 0)
    has_offset = opcode in (96, 97)
    return {
        'parentScript': parent,
        'parentBank': 0,
        'childScript': target,
        'childBank': 0,
        'opcode': opcode,
        'registrationFlags': 4 if opcode == 90 else 2 if opcode == 91 else 6 if opcode == 92 else 0,
        'detached': opcode in (95, 97),
        'hasOffset': has_offset,
        'offsetXWord': payload[1] if has_offset and len(payload) > 1 else None,
        'offsetYWord': payload[2] if has_offset and len(payload) > 2 else None,
        'offsetXMasked': bool(mask & 2) if has_offset else False,
        'offsetYMasked': bool(mask & 4) if has_offset else False,
        'offsetX': as_float(payload[1]) if has_offset and len(payload) > 1 and not (mask & 2) else None,
        'offsetY': as_float(payload[2]) if has_offset and len(payload) > 2 and not (mask & 4) else None,
        'dynamicMaskedTarget': bool(mask & 1),
        'commandOffset': command.get('offset'),
        'commandTime': command.get('time'),
        'raw': command.get('raw', ''),
    }


def script_metadata(script):
    ops = Counter(command['opcode'] for command in script['commands'])
    layers = set()
    modes = set()
    geometry = []
    sprites = []
    holds = loops = timers = 0
    for command in script['commands']:
        op = command['opcode']
        payload = words(command)
        if op == 68 and payload:
            layers.add(payload[0] & 255)
        elif op == 67 and payload:
            modes.add(payload[0] & 31)
        elif op in (84, 101) and payload:
            modes.add(9 if op == 84 else 13)
            geometry.append({'opcode': op, 'count': payload[0]})
        elif op in (104, 105) and len(payload) > 1:
            modes.add(16 if op == 104 else 17)
            geometry.append({'opcode': op, 'radius': as_float(payload[0]), 'count': payload[1]})
        elif op == 108 and len(payload) > 1:
            modes.add(18)
            geometry.append({'opcode': op, 'radius': as_float(payload[0]), 'width': as_float(payload[1])})
        elif op == 114 and payload:
            modes.add(14)
            geometry.append({'opcode': op, 'count': payload[0]})
        elif op == 3 and payload:
            sprites.extend(signed(value) for value in payload)
        elif op == 63:
            holds += 1
        elif op == 4:
            loops += 1
        elif op == 75:
            timers += 1

    return {
        'script': script['sourceId'],
        'index': script.get('index'),
        'entry': script.get('entry'),
        'offset': script.get('offset'),
        'ops': sorted(ops),
        'opCounts': dict(sorted(ops.items())),

        'layers': sorted(layers),
        'modes': sorted(modes),
        'geometry': geometry,
        'sprites': sorted(set(sprites)),
        'negativeSprites': sorted(value for value in set(sprites) if value < 0),
        'requiresAscii313': any(value < 0 for value in sprites),
        'controlFlow': {'op4Loops': loops, 'op63Holds': holds,
                        'op75Timers': timers, 'lastOpcode': script['commands'][-1]['opcode'] if script['commands'] else None},
    }


def main():
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    manifest_rel = catalog['variants']['ja']['manifest']
    variant = (ROOT / 'local' / manifest_rel).parent
    bullet_meta_path = variant / 'animations' / 'bullet.json'
    bullet_anm_path = variant / 'raw' / 'bullet.anm'
    meta = json.loads(bullet_meta_path.read_text(encoding='utf-8'))

    scripts = {script['sourceId']: script_metadata(script) for script in meta['scripts']}
    spawn_edges = []
    for script in meta['scripts']:
        for command in script['commands']:
            if command['opcode'] in SPAWN_OPS:
                spawn_edges.append(spawn_record(script['sourceId'], command))

    incoming = defaultdict(list)
    outgoing = defaultdict(list)
    for edge in spawn_edges:
        if edge['childScript'] is not None:
            incoming[edge['childScript']].append(edge['parentScript'])
            outgoing[edge['parentScript']].append(edge['childScript'])

    def reaches(start, target, seen=None):
        if start == target:
            return True
        if seen is None:
            seen = set()
        if start in seen:
            return False
        seen.add(start)
        return any(reaches(child, target, seen) for child in outgoing.get(start, []))

    for edge in spawn_edges:
        child = edge['childScript']
        edge['parentNested'] = bool(incoming.get(edge['parentScript']))
        edge['childHasChildren'] = bool(outgoing.get(child))
        edge['cycle'] = child is not None and reaches(child, edge['parentScript'])
        edge['parentMeta'] = scripts[edge['parentScript']]
        edge['childMeta'] = scripts.get(child) if child is not None else None


    families = []
    for parent in sorted({edge['parentScript'] for edge in spawn_edges}):
        edges = [edge for edge in spawn_edges if edge['parentScript'] == parent]
        children = sorted({edge['childScript'] for edge in edges if edge['childScript'] is not None})
        one_layer = all(not outgoing.get(child) for child in children)
        all_attached_op88 = all(
            edge['opcode'] == 88 and edge['registrationFlags'] == 0 and not edge['detached']
            and not edge['hasOffset'] and not edge['dynamicMaskedTarget'] for edge in edges)
        parent_meta = scripts[parent]
        clone_children = [scripts[child] for child in children if child in scripts]
        clone_shape = (
            parent != CLONE_PARENT and len(edges) == 3 and len(children) == 3
            and all_attached_op88 and one_layer
            and sorted(edge['commandOffset'] for edge in edges) == [24, 36, 48]
            and sorted(edge['commandTime'] for edge in edges) == [0, 3, 4]
            and parent_meta['ops'] == sorted(CLONE_PARENT_OPS)
            and [child['ops'] for child in clone_children] == [sorted(value) for value in CLONE_CHILD_OPS]
        )
        families.append({
            'parentScript': parent,
            'parentIsGraphRoot': not incoming.get(parent),
            'parentNested': bool(incoming.get(parent)),
            'childScripts': children,
            'edgeCount': len(edges),
            'oneLayer': one_layer,
            'allAttachedOp88NoFlagsNoOffset': all_attached_op88,
            'parentOps': parent_meta['ops'],
            'clone197Shape': clone_shape,
            'parentLayers': parent_meta['layers'],
            'childLayers': sorted({layer for child in children if child in scripts for layer in scripts[child]['layers']}),
            'parentModes': parent_meta['modes'],
            'childModes': sorted({mode for child in children if child in scripts for mode in scripts[child]['modes']}),
            'parentSprites': parent_meta['sprites'],
            'childSprites': sorted({sprite for child in children if child in scripts for sprite in scripts[child]['sprites']}),
            'ascii313': parent_meta['requiresAscii313'] or any(
                scripts[child]['requiresAscii313'] for child in children if child in scripts),
        })

    candidate_families = [family for family in families if family['clone197Shape']]
    edge_counts = Counter(edge['opcode'] for edge in spawn_edges)
    combined = hashlib.sha256(bullet_anm_path.read_bytes() + bullet_meta_path.read_bytes()).hexdigest()

    result = {
        'schema': 'th128-boss-child-family-catalog/1',
        'generatedBy': 'tests/gameplay/th128/research/boss_child_family_catalog.py',
        'activeGeneration': {
            'catalog': str(CATALOG.relative_to(ROOT)),
            'variant': 'ja',
            'manifest': manifest_rel,
        },
        'data': {
            'bulletAnm': {'path': str(bullet_anm_path.relative_to(ROOT)),
                          'bytes': bullet_anm_path.stat().st_size, 'sha256': sha(bullet_anm_path)},
            'bulletJson': {'path': str(bullet_meta_path.relative_to(ROOT)),
                           'bytes': bullet_meta_path.stat().st_size, 'sha256': sha(bullet_meta_path)},
            'combinedSha256': combined,
            'bank': 0,
            'scripts': len(meta['scripts']),
            'edges': len(spawn_edges),
            'opcodeCounts': dict(sorted(edge_counts.items())),
            'graphRoots': sum(1 for script in scripts if not incoming.get(script)),
            'graphRootsWithChildren': sum(1 for family in families if family['parentIsGraphRoot']),
            'nestedEdgeCount': sum(1 for edge in spawn_edges if edge['childHasChildren']),
            'cycleCount': sum(1 for edge in spawn_edges if edge['cycle']),
            'dynamicMaskedTargetCount': sum(1 for edge in spawn_edges if edge['dynamicMaskedTarget']),
        },
        'scripts': {str(key): value for key, value in sorted(scripts.items())},
        'edges': spawn_edges,
        'families': families,
        'candidateFamilies': candidate_families,
        'notes': [
            'Only bank 0 bullet.anm/bullet.json; no ECL stage ownership is inferred.',
            'Layers/modes/geometry are command-declared, not atlas-rect screen layout guesses.',
            'Op63 hold/op4 loop/op75 timer are recorded; final op1 time is not treated as natural lifetime.',
            'Clone197Shape is topology-only; child op support and a new targeted family matrix are still required.',
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    print(json.dumps({
        'output': str(OUTPUT.relative_to(ROOT)),
        'bytes': OUTPUT.stat().st_size,
        'data': result['data'],
        'candidates': [(family['parentScript'], family['childScripts']) for family in candidate_families],
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
