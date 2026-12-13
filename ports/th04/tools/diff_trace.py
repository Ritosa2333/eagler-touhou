#!/usr/bin/env python3
"""Compare raw GAME=4 frame labels (no alignment search or tolerance).

python tools/diff_trace.py GOLDEN --segment 4 --actual PORT.jsonl
python tools/diff_trace.py GOLDEN --port 1=demo1.jsonl --port 4=seg4.jsonl --json summary.json

v1 golden f=0 is an eyecatch observation, compared with stage_init. In v2,
initialization is separate and ALL frame labels (including 0) are post-body.
No label shifts or replacement of missing bodies. Polling is not atomic.
Score is displayed points; score_delta is native trailing-zero-less units.
Missing golden observations are never fabricated as expected engine states.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import sys

BASE_FIELDS = ('px', 'py', 'ring_p', 'ring_crc32', 'lcg_seed', 'power', 'score',
               'score_delta', 'score_total', 'lives', 'bombs', 'playperf', 'hit')
V2_FIELDS = ('rank', 'turbo_mode', 'playperf_min', 'playperf_max',
             'score_delta_frame', 'extends_gained', 'stage_point_items',
             'stage_graze', 'dream', 'dream_score', 'item_playperf_raise',
             'item_playperf_lower', 'bullet_template_angle', 'item_drop_cycle',
             'miss_time', 'bombing', 'bomb_frame', 'respawn', 'invinc', 'continues',
             'input_key_det', 'input_shift', 'shot_hit_counter', 'power_overflow')
FIELDS = BASE_FIELDS + V2_FIELDS

# v3 frame rows omit per-stage constants (and the full ring/resident strings).
# A frame that carries a value updates the inherited context; otherwise the
# value from stage_init (or the last frame that changed it) is used.
INHERIT_FIELDS = ('rank', 'turbo_mode', 'playperf_min', 'playperf_max',
                  'ring_crc32', 'credit_lives', 'credit_bombs', 'resident_rank',
                  'resident_stage', 'playchar_ascii', 'shottype', 'demo_stage',
                  'demo_num', 'zunsoft_shown', 'resident_turbo_mode',
                  'end_sequence', 'slow_frames', 'frames', 'total_slow_frames',
                  'overlay1', 'score_raw', 'continues')


def read_jsonl(path):
    with Path(path).open(encoding='utf-8-sig') as f:
        for line_no, line in enumerate(f, 1):
            if line.strip():
                try:
                    yield json.loads(line)
                except ValueError as e:
                    raise ValueError(f'{path}:{line_no}: {e}') from e


def resident(hex_string):
    """TH04 byte-packed resident_t, not the TH05 layout. No invented fields."""
    b = bytes.fromhex(hex_string)
    if len(b) < 64 or b[:11] != b'HUMAConfig\0':
        raise ValueError('invalid GAME=4 resident prefix')
    result = dict(zip(('lives', 'credit_lives', 'bombs', 'credit_bombs', 'difficulty'), b[11:16]))
    result.update(stage=b[17], chara=b[18]-ord('0'), shot=b[25],
                  misses=b[49], bombs_used=b[50], demo=b[62])
    if len(b) > 73:
        result['turbo'] = b[73]  # v1 API compatibility; not the live turbo field
        result['resident_turbo_mode'] = b[73]
    return result


def normalize(row):
    r = dict(row)
    if 'resident_hex' in r:
        for key, value in resident(r['resident_hex']).items():
            r.setdefault(key, value)
    if 'score' in r and 'score_delta' in r:
        r['score_total'] = r['score'] + r['score_delta'] * 10
    if 'miss_count' in r:
        r.setdefault('misses', r['miss_count'])  # v3 scalar replaces resident[49]
    r.setdefault('boundary_gap', 1)  # v3 omits the normal value of 1
    if 'input_key_det' not in r and 'key_det' in r:
        r['input_key_det'] = r['key_det']
    if 'input_shift' not in r and 'shift' in r:
        r['input_shift'] = r['shift']
    return r


def is_v2(row):
    return (row.get('schema_version', 1) >= 2 or 'input_key_det' in row or
            len(row.get('resident_hex', '')) >= 512 or
            row.get('type') in ('state_event', 'boundary_gap', 'summary'))


def golden_segments(path):
    result, global_events = {}, []
    version = 1
    for row in read_jsonl(path):
        if is_v2(row):
            version = max(version, 2)
        declared = row.get('schema_version')
        if isinstance(declared, int):
            version = max(version, declared)
        if row.get('type') not in ('stage_init', 'frame'):
            if 'segment' in row:
                s = result.setdefault(row['segment'], {'init': None, 'frames': {}, 'events': []})
                s['events'].append(row)
            else:
                global_events.append(row)
            continue
        s = result.setdefault(row['segment'], {'init': None, 'frames': {}, 'events': []})
        s['schema_version'] = max(s.get('schema_version', 1), 2 if is_v2(row) else version)
        if row['type'] == 'stage_init':
            if s['init'] is not None:
                raise ValueError('duplicate stage_init')
            s['init'] = normalize(row)
        else:
            f = row['frame']
            if f in s['frames'] or (s['frames'] and f <= next(reversed(s['frames']))):
                raise ValueError('duplicate or non-monotonic golden frame')
            s['frames'][f] = normalize(row)
    for s in result.values():
        s['global_events'] = global_events
        s['schema_version'] = max(s.get('schema_version', 1), version)
        inherit_frame_statics(s)
    return result


def inherit_frame_statics(segment):
    """Fill v3's omitted static frame fields from stage_init and prior frames."""
    if segment.get('schema_version', 1) < 3:
        return  # v1/v2 frames are self-contained; never reinterpret them
    init = segment.get('init')
    if not init:
        return
    context = {name: init[name] for name in INHERIT_FIELDS if name in init}
    for frame in sorted(segment['frames']):
        row = segment['frames'][frame]
        for name in INHERIT_FIELDS:
            if name in row:
                context[name] = row[name]
            elif name in context:
                row[name] = context[name]


def actual_frames(path, stage, legacy_init=True):
    frames, init = {}, None
    for row in read_jsonl(path):
        if row.get('stage') != stage:
            continue
        if row.get('type') == 'stage_init':
            if init is not None:
                raise ValueError('multiple actual stages; dump a single segment per file')
            init = normalize(row)
        elif row.get('type') == 'frame':
            if row['frame'] in frames:
                raise ValueError('duplicate actual frame')
            frames[row['frame']] = normalize(row)
    if init is None:
        raise ValueError('actual dump lacks stage_init')
    # Preserve the explicit distinction between initialization and simulated f0.
    if legacy_init:
        frames[0] = init
    return frames


def differences(g, p, fields=FIELDS):
    if p is None:
        return {'missing_frame': {'golden': g['frame'], 'actual': None}}
    result = {}
    for field in fields:
        if field not in g or (field in V2_FIELDS and field not in p):
            continue  # additive fields compare only when present on both sides
        if field not in p or g[field] != p[field]:
            item = {'golden': g[field], 'actual': p.get(field)}
            if isinstance(g[field], (int, float)) and isinstance(p.get(field), (int, float)):
                item['delta'] = p[field] - g[field]
            result[field] = item
    return result


def compare(segment, golden, actual, details=None):
    gs = golden['frames']
    if not gs or golden['init'] is None:
        raise ValueError(f'segment {segment} is incomplete')
    v2 = golden.get('schema_version', 1) >= 2
    start, end = (0 if v2 and golden['init']['frame'] == 0 else min(gs)), max(gs)
    ps = actual_frames(actual, golden['init']['stage'], legacy_init=not v2)
    actual_init = next(normalize(r) for r in read_jsonl(actual)
                       if r.get('type') == 'stage_init' and r.get('stage') == golden['init']['stage'])
    gaps = [f for f in range(start, end+1) if f not in gs]
    first = None
    first_by_field = {}
    counts = {k: {'match': 0, 'mismatch': 0, 'unavailable': 0} for k in FIELDS}
    exact = prefix = 0
    for f in range(start, end+1):
        g, p = gs.get(f), ps.get(f)
        diff = differences(g, p) if g else {}
        input_interpolated = bool(p and p.get('interpolated'))
        if g:
            for field, count in counts.items():
                if p is None or field not in g or field not in p:
                    count['unavailable'] += 1
                else:
                    count['match' if g[field] == p[field] else 'mismatch'] += 1
            if not diff:
                exact += 1
                if first is None:
                    prefix += 1
            else:
                for field, delta in diff.items():
                    first_by_field.setdefault(field, {'frame': f, **delta})
                if first is None:
                    first = {'frame': f, 'fields': diff,
                             'dropped_poll_at_or_before': any(x <= f for x in gaps),
                             'input_interpolation_at_or_before': any(
                                 row.get('interpolated', False) for n, row in ps.items() if n <= f)}
                    first.update(attribution(gs, ps, f, gaps, golden.get('events', [])))
        if details:
            details.write(json.dumps({'segment': segment, 'frame': f,
                                      'interpolated': g is None,
                                      'input_interpolated': input_interpolated,
                                      'golden_observed': g is not None,
                                      'actual_present': p is not None, 'differences': diff})+'\n')
    common = sorted(set(gs) & set(ps))
    common_end = common[-1] if common else None
    state_fields = FIELDS + ('misses', 'bombs_used')
    end_diff = differences(gs[end], ps.get(end), state_fields)
    unavailable = [f for f in FIELDS if any(f not in row for row in gs.values())]
    return {'segment': segment, 'actual_path': str(actual), 'range': [start, end],
            'golden_observed': len(gs), 'dropped_polls': len(gaps),
            'schema_version': golden.get('schema_version', 1), 'field_counts': counts,
            'initial_differences': differences(golden['init'], actual_init) if v2 else {},
            'capture_diagnostics': capture_diagnostics(golden),
            'first_dropped_poll': gaps[0] if gaps else None,
            'exact_observed_frames': exact, 'matching_prefix_observations': prefix,
            'matching_prefix_end': (first['frame']-1 if first else end),
            'first_divergence': first, 'first_by_field': first_by_field,
            'unavailable_golden_fields': unavailable,
            'initial_playperf_known': actual_init.get('initial_playperf_known'),
            'initial_turbo_known': actual_init.get('initial_turbo_known'),
            'actual_end_frame': max(ps), 'common_end_frame': common_end,
            'end_differences': end_diff,
            'golden_end': {k: gs[end].get(k) for k in state_fields},
            'actual_at_golden_end': {k: ps.get(end, {}).get(k) for k in state_fields},
            'actual_end': {k: ps[max(ps)].get(k) for k in state_fields},
            'common_end_differences': differences(gs[common_end], ps[common_end], state_fields) if common_end is not None else None}


def capture_diagnostics(golden):
    events = golden.get('events', []) + golden.get('global_events', [])
    counts = {}
    for row in events:
        kind = row.get('event', row.get('type', 'unknown'))
        counts[kind] = counts.get(kind, 0) + 1
    return {'event_counts': counts,
            'state_events': [{k: r[k] for k in ('type', 'event', 'frame', 'changes',
                                               'frame_stationary', 'phase', 'note') if k in r}
                             for r in events if r.get('type') in ('state_event', 'stationary', 'resumed', 'exit', 'boundary_gap')],
            'summaries': [r for r in events if r.get('type') == 'summary'],
            'boundary_gaps': [{'frame': f, 'boundary_gap': r['boundary_gap']}
                              for f, r in golden['frames'].items() if r.get('boundary_gap', 1) > 1]}


def attribution(gs, ps, frame, gaps, events):
    nearby = []
    for f in range(max(0, frame-1), frame+2):
        g, p = gs.get(f, {}), ps.get(f, {})
        nearby.append({'frame': f, 'golden_input_source': g.get('input_source', 'v1_raw'),
                       'actual_input_source': p.get('input_source'),
                       'boundary_gap': g.get('boundary_gap'),
                       'golden_input': [g.get('input_key_det'), g.get('input_shift')],
                       'actual_input': [p.get('input_key_det'), p.get('input_shift')]})
    reasons = []
    if any(f <= frame for f in gaps):
        reasons.append('missing_body_at_or_before_divergence')
    if any(r.get('boundary_gap', 1) > 1 for f, r in gs.items() if f <= frame):
        reasons.append('boundary_gap_at_or_before_divergence')
    if any('idle-only' in r.get('input_source', '') and r.get('input_key_det', 0) == 0
           for f, r in gs.items() if f <= frame):
        reasons.append('unverified_zero_candidate_at_or_before_divergence')
    if any(r.get('input_missing') or r.get('interpolated') for f, r in ps.items() if f <= frame):
        reasons.append('actual_missing_input')
    if any(r.get('type') == 'boundary_gap' and r.get('frame', 0) <= frame for r in events):
        reasons.append('boundary_gap_event')
    g, p = gs.get(frame, {}), ps.get(frame, {})
    known = all(k in g and k in p for k in ('input_key_det', 'input_shift'))
    identical = known and all(g[k] == p[k] for k in ('input_key_det', 'input_shift'))
    category = ('possible_recorder_capture_artifact' if reasons else
                'input_divergence' if known and not identical else
                'engine_logic_divergence' if identical else 'undetermined_inputs_unavailable')
    return {'attribution': category, 'capture_risk_reasons': reasons,
            'inputs_identical': identical if known else None, 'nearby_input_evidence': nearby,
            'note': 'Attribution is diagnostic, not proof of causation; transient polling is unverified.'}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('golden', type=Path)
    p.add_argument('--segment', type=int)
    p.add_argument('--actual', type=Path)
    p.add_argument('--port', action='append', default=[], metavar='SEG=PATH')
    p.add_argument('--json', type=Path)
    p.add_argument('--details', type=Path, help='JSONL diff, including every unobserved polling frame')
    a = p.parse_args(argv)
    ports = {}
    for spec in a.port:
        segment, path = spec.split('=', 1)
        ports[int(segment)] = Path(path)
    if a.actual:
        if a.segment is None:
            p.error('--actual requires --segment')
        ports[a.segment] = a.actual
    if not ports:
        p.error('provide --segment N --actual FILE or one or more --port N=FILE')
    golden = golden_segments(a.golden)
    missing = sorted(set(ports) - set(golden))
    if missing:
        raise ValueError(f'golden trace lacks segment(s) {missing}; available: {sorted(golden)}')
    detail_file = a.details.open('w', encoding='utf-8') if a.details else None
    try:
        results = [compare(s, golden[s], path, detail_file) for s, path in sorted(ports.items())]
    finally:
        if detail_file:
            detail_file.close()
    print('| SEG | exact/observed | matching prefix* | first observed mismatch | prior poll gap | end |')
    print('|---:|---:|---|---|---|---|')
    for r in results:
        d = r['first_divergence']
        first = f"{d['frame']}: {', '.join(d['fields'])}" if d else 'none'
        prior = str(d['dropped_poll_at_or_before']) if d else '-'
        print(f"| {r['segment']} | {r['exact_observed_frames']}/{r['golden_observed']} | "
              f"{r['range'][0]}..{r['matching_prefix_end']} | {first} | {prior} | "
              f"{', '.join(r['end_differences']) or 'match'} |")
        if d:
            print('  '+json.dumps(d, sort_keys=True))
        print('  capture: '+json.dumps(r['capture_diagnostics'], sort_keys=True))
    print('* Exact frame labels; v1 f0 is initialization, v2 f0 is a body. Gaps are not matches.')
    print('Absent fields are UNAVAILABLE. Attribution cannot prove capture/engine causation.')
    if a.json:
        a.json.write_text(json.dumps(results, indent=2)+'\n', encoding='utf-8')
    return int(any(r['first_divergence'] or r['end_differences'] or
                   r['dropped_polls'] or r['initial_differences'] for r in results))


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError) as e:
        sys.exit(f'diff_trace: {e}')
