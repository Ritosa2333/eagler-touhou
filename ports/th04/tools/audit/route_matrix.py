"""Reproduce the independent Windows TH04 logic routes without player RPYs."""
import argparse
import json
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass

from capture_stage import encode, run as capture, verify_repeat
from run_stage import run as replay


@dataclass(frozen=True)
class Route:
    name: str
    stage: int
    rank: int
    player: int
    shot: int
    lives: int
    bombs: int
    power: int
    frames: int
    guided: bool
    seed: int
    expected: str

    def plan(self):
        start = dict(stage=self.stage-1, rank=self.rank, player=self.player, shot=self.shot,
                     lives=self.lives, bombs=self.bombs, power=self.power, turbo=1, seed=self.seed)
        return encode(start, [0]*self.frames, False)


def routes():
    yield Route('easy5rb', 5,0,0,1,6,6,128,24000,True,372908167,'bad')
    yield Route('normal6mb', 6,1,1,1,6,6,128,24000,True,152380507,'good')
    yield Route('hard4mb', 4,2,1,1,6,6,128,26000,True,1031065137,'next_stage')
    yield Route('extra7rb', 7,4,0,1,6,6,128,34000,True,546698842,'extra')
    yield Route('continue', 1,1,1,1,1,2,1,4200,False,318,'game_execl')
    yield Route('lost6', 6,1,0,1,1,2,1,6000,False,318,'bad')
    for rank in range(4):
        for player in range(2):
            for shot in range(2):
                yield Route(f'opening{rank}{player}{shot}', 1,rank,player,shot,3,2,1,950,True,318,'input_end')
    yield Route('normal1rb', 1,1,0,1,3,2,1,18000,True,318,'next_stage')
    yield Route('hard2ma', 2,2,1,0,3,2,64,18000,True,907305641,'next_stage')
    yield Route('normal3ra', 3,1,0,0,3,2,64,22000,True,756345549,'next_stage')
    yield Route('lunatic1mb', 1,3,1,1,3,2,1,18000,True,261708117,'next_stage')
    # The full Extra RB run covers the fourth combination.
    for player,shot in [(0,0),(1,1),(1,0)]:
        yield Route(f'ex{player}{shot}', 7,4,player,shot,3,2,128,1200,True,318,'input_end')


def check(route, src, target):
    meta = json.loads((src/'capture.json').read_text())
    plan = (src/'stage.bin').read_bytes()
    if (route.plan()[:44] != plan[:44] or meta['termination'] != route.expected
            or (not route.guided and plan != route.plan())):
        raise ValueError('Unexpected route or termination: '+route.name)
    receipt = json.loads((target/'run.json').read_text())
    if not receipt.get('repeat') or receipt['oracle'] != meta:
        raise ValueError('Missing repeat or wrong reference')
    logic = json.loads((target/'logic.json').read_text())
    if logic['frames'] != meta['frames'] or 'boss_private_samples' not in logic:
        raise ValueError('Incomplete logic coverage')
    terminal = None
    if meta['quit'] >= 256:
        terminal = json.loads((target/'terminal.json').read_text())
        if terminal['retail_code']+256 != meta['quit']:
            raise ValueError('Wrong MAINE boundary')
        if route.name == 'continue' and terminal['matched']['continues'] != 3:
            raise ValueError('Did not use all three continues')
    return dict(name=route.name, frames=logic['frames'], termination=route.expected,
                mismatches=logic['mismatches'], pools=logic['pools'],
                private=logic['boss_private_samples'], exe=receipt['exe_sha256'])


def execute(job):
    route, args = job
    src = args.gold/route.name
    target = args.output/route.name
    if args.capture:
        second = src.with_name(src.name+'-repeat')
        capture(args.genso, src, route.plan(), guide=route.guided)
        # Freeze player input. The second DOS run has no access to the guide.
        capture(args.genso, second, (src/'stage.bin').read_bytes())
        (src/'repeat.json').write_text(json.dumps(verify_repeat(src, second), indent=2))
    if not (src/'repeat.json').is_file():
        raise ValueError('Use --capture to generate verified references first')
    replay(src, target, args.exe, args.genso, False, skip_render=not args.draw)
    return check(route, src, target)


def main():
    catalog = {r.name:r for r in routes()}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('gold', type=Path, help='Retail captures, new directory with --capture')
    parser.add_argument('output', type=Path, help='New Windows results directory')
    parser.add_argument('--capture', action='store_true')
    parser.add_argument('--draw', action='store_true', help='Render every body instead of skipping presentation')
    parser.add_argument('--genso', type=Path, default=Path('../th04-recorder-kit/GENSO'))
    parser.add_argument('--exe', type=Path, default=Path('build/th04-port.exe'))
    parser.add_argument('--routes', nargs='+', choices=catalog)
    parser.add_argument('--jobs', type=int, default=2, choices=range(1,9))
    args = parser.parse_args()
    for key in ('exe','genso','gold','output'):
        setattr(args, key, getattr(args,key).resolve())
    if args.output.exists() or (args.capture and args.gold.exists()) or args.gold == args.output:
        parser.error('Use separate paths and a fresh output directory')
    selected = [catalog[n] for n in dict.fromkeys(args.routes or catalog)]
    with ProcessPoolExecutor(args.jobs) as pool:
        rows = list(pool.map(execute, [(route,args) for route in selected]))
    if len({r['exe'] for r in rows}) != 1:
        raise ValueError('Executable changed between runs')
    (args.output/'matrix.json').write_text(json.dumps(rows,indent=2))
    print(len(rows), 'routes,', sum(r['frames'] for r in rows), 'frames')
    return int(any(r['mismatches'] for r in rows))


if __name__ == '__main__':
    raise SystemExit(main())
