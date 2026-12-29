#!/usr/bin/env python3
"""Exercise an installed TH06 or TH07 SDL callback host with a user-supplied archive.

Run on Linux with a GLES driver. All writes go to a temporary directory. Reuse
the same archive and test command when changing the underlying game sources.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def run(game, program, archive, work):
    env = dict(os.environ, SDL_VIDEO_DRIVER='offscreen', SDL_AUDIO_DRIVER='dummy', LP_NUM_THREADS='2')
    config = work / 'touch.json'
    saves = work / 'save α'
    command = [program, '--content', program.parent, '--save', saves, '--no-music',
               '--limit-presentation-to-60', '--no-vsync', '--always-hitbox']

    def reject(*args):
        outcome = subprocess.run([*command, *args], cwd=work, env=env, timeout=15,
                                 stdout=subprocess.DEVNULL)
        if outcome.returncode != 1:
            raise AssertionError(f'expected rejection, got exit {outcome.returncode}')

    reject('--archive', work / 'missing')
    reject('--archive', archive, '--launcher-room')
    reject('--archive', archive, '--touch-config', config)
    if saves.exists() and any(saves.iterdir()):
        raise AssertionError('rejected launch changed save data')

    controls = 'focus fire bomb joystick escape restart function thpracTab thpracMenu'.split()
    panel = {'controls': {name: {} for name in controls}}
    touch = {'schema': 'eagler-touhou/native-touch/1',
             'profiles': {'portrait': panel, 'landscape': panel},
             'options': {'touchMovementMode': 'joystick'}, 'fontPrefix': str(work / 'missing')}
    config.write_text(json.dumps(touch))
    reject('--archive', archive, '--touch-config', config)
    touch['fontPrefix'] = str(ROOT / 'native/assets/fonts/touch-sc')
    config.write_text(json.dumps(touch))

    for extra in ([], ['--touch-config', config]):
        with subprocess.Popen([*command, '--archive', archive, *extra], cwd=work, env=env,
                              stdout=subprocess.DEVNULL) as process:
            try:
                process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                # SDL maps SIGTERM to SDL_EVENT_QUIT and calls SDL_AppQuit.
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    raise
                if process.returncode != 0:
                    raise AssertionError(f'unclean SDL exit {process.returncode}')
            else:
                raise AssertionError(f'premature exit {process.returncode}')
        filename = '東方紅魔郷.cfg' if game == 'th06' else 'th07.cfg'
        if not (saves / filename).stat().st_size or (work / filename).exists():
            raise AssertionError('configuration was not isolated')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game', choices=['th06', 'th07'])
    parser.add_argument('installation', type=Path)
    parser.add_argument('archive', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='callback-host-') as scratch:
        run(args.game, args.installation.resolve() / 'bin' / args.game,
            args.archive.resolve(strict=True), Path(scratch))
    print(f'{args.game} callback host OK')
