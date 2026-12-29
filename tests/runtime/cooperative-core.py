"""Run the TH06 and TH07 adapters against the production cooperative core."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[2]


def run(game, mode, output):
    src = ROOT / 'ports' / game / 'src'
    common = ROOT / 'common' / 'core' / 'netplay'
    samples = ROOT / 'tests' / game
    shared = ROOT / 'tests' / 'runtime'

    def check(name, *sources, flags=(), standard='c++17'):
        binary = output / (name + ('.exe' if os.name == 'nt' else ''))
        print(f'{game} / {name}', flush=True)
        subprocess.run([os.environ.get('CXX', 'g++'), '-std=' + standard, '-UNDEBUG',
                        '-I', src, '-I', ROOT / 'common/include', '-I', samples,
                        *flags, *sources, '-o', binary], check=True)
        subprocess.run([binary], check=True, cwd=output)

    if mode != 'replay':
        wire = [common / 'NetplayCore.cpp', common / 'NetplayProtocol.cpp']
        check('protocol', shared / 'cooperative-core.cpp', *wire, common / 'NetplaySession.cpp')
        check('delivery', shared / 'cooperative-delivery.cpp', *wire)
        check('input', shared / 'cooperative-input.cpp', common / 'NetplayInput.cpp',
              flags=['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY'])
        effects = src / 'netplay/NetplaySideEffects.cpp'
        check('music', shared / 'cooperative-music.cpp', effects)
        if game == 'th06':
            check('miss', samples / 'confirmed-miss.cpp', effects)
            check('gameplay', samples / 'gameplay-session.cpp', src / 'multiplayer/GameplaySession.cpp')
        else:
            check('lzss', samples / 'lzss.cpp', src / 'pbg4/Lzss.cpp', flags=['-O2'])

    if mode == 'portable':
        return
    # LTO drops unused calls to the host, retaining the actual replay and dialogue callbacks.
    sources = [samples / 'replay-input-test.cpp', src / 'ReplayManager.cpp']
    if game == 'th06':
        sources.extend(src / name for name in ('Gui.cpp', 'ZunTimer.cpp', 'Chain.cpp',
                                              'LocalizationStub.cpp', 'PracticeRuntimeStub.cpp'))
    else:
        sources.append(src / 'pbg4/Lzss.cpp')
    flags = ['-O2', '-flto', '-I', src.parent / 'vendored/SDL/include']
    check('replay-normal', *sources, flags=flags, standard='c++20')
    check('replay-multiplayer', *sources, src / 'netplay/NetplaySideEffects.cpp', common / 'NetplayInput.cpp',
          flags=[*flags, '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY', '-DTH_ENABLE_NETPLAY'], standard='c++20')
    if mode == 'all':
        subprocess.run([sys.executable, '-B', shared / 'cooperative-rules.py', game], check=True)
        if game == 'th07':
            for script in ('multiplayer-localization-texture-slot-test.py', 'texture-binding-contract-test.py'):
                subprocess.run([sys.executable, '-B', src.parent / 'audit/source-contracts' / script], check=True)
        check('journal', ROOT / 'common/tests/rollback-journal-test.cpp', common / 'RollbackJournal.cpp')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game', choices=['th06', 'th07'])
    parser.add_argument('--mode', choices=['portable', 'replay', 'all'], default='all')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix=args.game + '-core-') as directory:
        run(args.game, args.mode, Path(directory))
