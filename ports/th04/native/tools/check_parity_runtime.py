#!/usr/bin/env python3
"""Retail-asset integration checks; run explicitly after building the desktop port.

python tools/check_parity_runtime.py --exe build/th04-port.exe --work SCRATCH
The work directory must contain DEMO1.REC..DEMO4.REC (lossless retail copies).
No reference or asset files are modified. Outputs stay in --work/parity_checks.
"""
import argparse
import json
from pathlib import Path
import struct
import subprocess
import zlib


def rows(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--exe', required=True, type=Path)
    p.add_argument('--work', required=True, type=Path)
    p.add_argument('--golden', type=Path, default=Path(__file__).resolve().parents[1] / 'traces/th04_live_20261207_130151.jsonl')
    p.add_argument('--existing-replay', type=Path, help='Also smoke-load an existing replay (first recorded stage)' )
    a = p.parse_args()
    exe, work = a.exe.resolve(), a.work.resolve()
    out = work / 'parity_checks'
    out.mkdir(exist_ok=True)

    def run(name, args, frames, codes=(0,)):
        trace = out / (name + '.jsonl')
        command = [str(exe), *map(str, args), '--smoke-frames', str(frames), '--dump-trace', str(trace)]
        r = subprocess.run(command, cwd=work, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        (out / (name + '.log')).write_bytes(r.stdout)
        assert r.returncode in codes, (name, r.returncode, r.stdout.decode(errors='replace'))
        return rows(trace)

    # Live recording -> TST4 playback, including initial RNG and Practice seeking.
    cases = [(f'live{s}', ['--stage', s, '--chara', s % 2, '--shot', (s // 2) % 2]) for s in range(7)]
    cases += [('practice1', ['--stage', 0, '--practice', '--warp', 1, '--section', 0]),
              ('practice4', ['--stage', 3, '--practice', '--warp', 1, '--section', 0]),
              ('practiceEx', ['--stage', 6, '--practice', '--warp', 2, '--section', 0])]
    for name, launch in cases:
        replay = out / (name + '.rpy')
        frames = 1800 if name == 'live0' else 900
        recorded = run(name, [*launch, '--save-replay', replay, '--key', '160-850:90', '--key', '500-501:88'], frames)
        data = replay.read_bytes()
        assert b'TST4' in data
        stage = int(launch[1])
        played = run(name + '_play', ['--replay-file', replay, '--replay-stage', stage], frames)
        assert recorded == played, (name, 'record/playback trace mismatch')
        # Reverse-filled 256-byte ring, item-cycle IRand, 96 spark-angle IRands.
        seed = struct.unpack_from('<I', data, 312 + stage * 4)[0]
        ring = bytearray(256)
        for i in range(255, -1, -1):
            seed = (seed * 0x015a4e35 + 1) & 0xffffffff
            ring[i] = (seed >> 16) & 255
        for _ in range(97):
            seed = (seed * 0x015a4e35 + 1) & 0xffffffff
        assert recorded[0]['lcg_seed'] == seed, name
        assert recorded[0]['ring_crc32'] == zlib.crc32(ring), name
        print(name, 'TST4 record/playback byte-identical:', len(recorded) - 1, 'bodies')

    # Use virtual keys, not a synthetic replay word. This exercises the
    # platform scan-code conversion and the real input collector (#219).
    keypad = [(103, 0x100, -48, -48), (105, 0x200, 48, -48),
              (97, 0x400, -48, 48), (99, 0x800, 48, 48)]
    keys = []
    for i, (vk, _, _, _) in enumerate(keypad):
        keys += ['--key', f'{160+3*i}-{162+3*i}:{vk}']
    path = out / 'keypad.rpy'
    recorded = run('keypad', ['--stage', 0, '--save-replay', path, *keys], 180)
    for _, bit, dx, dy in keypad:
        indices = [i for i, row in enumerate(recorded) if row['key_det'] == bit]
        assert len(indices) == 2, (bit, indices)
        for i in indices:
            delta = tuple(recorded[i][k] - recorded[i-1][k] for k in ('px','py'))
            assert delta == (dx, dy), (bit, delta)
    assert recorded == run('keypad_play', ['--replay-file', path, '--replay-stage', 0], 180)
    print('Independent keypad diagonals and replay passed')

    # Replay container identity comes from this build's genuine saved file.
    identity = (out / 'live0.rpy').read_bytes()[:24]
    fields = ('frame', 'px', 'py', 'power', 'score', 'score_delta', 'ring_p', 'ring_crc32',
              'lcg_seed', 'lives', 'bombs', 'misses', 'bombs_used', 'playperf', 'hit', 'invinc', 'respawn')
    for n, stage, chara, shot in [(1, 3, 0, 0), (2, 0, 1, 0), (3, 2, 0, 1), (4, 1, 1, 1)]:
        demo = run(f'demo{n}', ['--demo', n, '--demo-rec', work / f'DEMO{n}.REC'], 4200)
        body = [r for r in demo if r['type'] == 'frame']
        assert [r['frame'] for r in body] == list(range(3996))
        assert max(r['misses'] for r in body) == 0
        rec = (work / f'DEMO{n}.REC').read_bytes()
        flags = bytes(int(i == stage) for i in range(7))
        data = identity + bytes(12) + struct.pack('<4i', 3, 3, 2, chara) + b'\0' + flags
        for value in [3, 3, 128, 0, 0, 0, 0, 20, 0]:
            data += struct.pack('<7i', *([value] * 7))
        data += struct.pack('<7I', *([318] * 7)) + struct.pack('<i', 3996)
        data += struct.pack('<3996H', *(rec[i] | (64 if rec[4000+i] else 0) for i in range(3996)))
        data += b'TSH5' + struct.pack('<I', 4) + bytes(7) + b'TST4' + struct.pack('<2I', 1, shot)
        replay = out / f'demo{n}_as_TST4.rpy'
        replay.write_bytes(data)
        played = run(f'demo{n}_TST4', ['--replay-file', replay, '--replay-stage', stage], 4200)
        assert len(demo) == len(played), (n, len(demo), len(played))
        for d, r in zip(demo, played):
            assert all(d[k] == r[k] for k in fields), (n, d['frame'], {k: (d[k], r[k]) for k in fields if d[k] != r[k]})
        print(f'DEMO{n}: 3996/3996 miss=0; non-demo TST4 physics/RNG identical')
    denied = out / 'denied_demo_save.rpy'
    denied.unlink(missing_ok=True)
    run('denied_demo_save', ['--demo', 1, '--save-replay', denied], 200, codes=(1,))
    assert not denied.exists()
    # Constructors may use IRand, but must not perturb a captured post-init state.
    from diff_trace import golden_segments
    golden = golden_segments(a.golden.resolve())[4]['init']
    restored = run('trace_restore', ['--replay-trace', a.golden.resolve(), '--segment', 4], 32, codes=(2,))[0]
    for k in ('px', 'py', 'power', 'score', 'score_delta', 'lcg_seed', 'ring_p', 'ring_crc32', 'lives', 'bombs'):
        assert restored[k] == golden[k], (k, restored[k], golden[k])
    if a.existing_replay:
        old = a.existing_replay.resolve()
        stage = next(i for i, flag in enumerate(old.read_bytes()[53:60]) if flag)
        existing = run('existing_replay', ['--replay-file', old, '--replay-stage', stage], 900)
        assert len(existing) > 1
        print('Existing replay loaded and simulated:', len(existing) - 1, 'bodies')
    print('Demo replay-save rejection and exact trace post-init restoration passed')
    print('All runtime parity checks passed')


if __name__ == '__main__':
    main()
