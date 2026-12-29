#!/usr/bin/env python3
"""Stage a different TH07 gameplay revision and run the current core checks.

The original checkout stays unchanged. Only gameplay source and header files
come from the candidate. The staged port uses the same CMake options, native
launcher, input, room, replay and test entry points as the baseline.
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
PORT = ROOT / 'ports/th07'
UNITS = ('BombData', 'BulletManager', 'EclManager', 'EffectManager', 'EnemyEclInstr',
         'EnemyManager', 'GameManager', 'ItemManager', 'Player', 'Rng', 'Stage')


def revision_files(revision):
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT)

    commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').decode().strip()
    candidate = {}
    for unit in UNITS:
        for extension in ('.cpp', '.hpp'):
            name = unit + extension
            candidate[name] = git('show', commit + ':ports/th07/src/' + name)
    changed = [name for name, data in candidate.items() if data != (PORT / 'src' / name).read_bytes()]
    if not changed:
        raise ValueError('The candidate has the same gameplay sources as this checkout')
    print(commit, 'changed gameplay files', *changed, flush=True)
    return candidate


def stage(destination, candidate):
    destination.mkdir(parents=True, exist_ok=False)
    port = destination / 'ports/th07'
    port.mkdir(parents=True)
    shutil.copyfile(PORT / 'CMakeLists.txt', port / 'CMakeLists.txt')
    for name in ('src', 'portable', 'resources'):
        shutil.copytree(PORT / name, port / name)
    for name, data in candidate.items():
        (port / 'src' / name).write_bytes(data)
    # Resolve the existing tests against the staged sources. Their __file__
    # paths determine the game root, so they must not be symlinks.
    for name in ('tests/runtime/callback', 'tests/th07', 'tests/replay', 'tests/practice'):
        shutil.copytree(ROOT / name, destination / name,
                        ignore=shutil.ignore_patterns('__pycache__'))
    for file in ('tests/runtime/cooperative-life-cases.hpp', 'tests/input/callback-touch-native.cpp',
                 'tests/input/callback-touch.cpp'):
        (destination / file).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / file, destination / file)
    (destination / 'common').symlink_to(ROOT / 'common', target_is_directory=True)
    for library in ('SDL', 'SDL_image', 'SDL_ttf'):
        include = Path('vendored') / library / 'include'
        if (PORT / include).is_dir():
            (port / include).parent.mkdir(parents=True)
            (port / include).symlink_to(PORT / include, target_is_directory=True)
    subprocess.run([sys.executable, '-B', destination / 'tests/runtime/callback/run-core.py', 'th07'],
                   cwd=port, check=True)
    print('Staged port for the same native host and room tests', port)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('revision')
    parser.add_argument('destination', type=Path, help='new scratch directory')
    args = parser.parse_args()
    stage(args.destination.resolve(), revision_files(args.revision))
