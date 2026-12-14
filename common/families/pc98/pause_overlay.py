"""Assemble a game-owned DOS pause hook and bind it to the original executable."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

FAMILY = Path(__file__).resolve().parent


def assemble(source, *, vote=False, **parameters):
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        (root / 'net-pause-config.inc').write_text(
            ''.join(f'%define {key} {value}\n' for key, value in parameters.items()),
            encoding='ascii')
        binary = root / 'pause.bin'
        subprocess.run([os.environ.get('NASM', 'nasm'), '-f', 'bin',
                        *(['-DNETWORK_RESTART_VOTE=1'] if vote else []),
                        '-I', root.as_posix() + '/', '-I', FAMILY.as_posix() + '/',
                        str(source), '-o', str(binary)], check=True)
        return binary.read_bytes()


def build(port, game, disk, main_path, patch):
    sys.path.insert(0, os.environ.get('PC98_HUD_TOOLS', str(port.parents[2] / 'tools')))
    from build_native_boss_hud import Fat12, mz_parts
    languages = {}
    for language in ('jp', 'cn'):
        path, manifest = disk(language)
        fs = Fat12(gzip.decompress(path.read_bytes()))
        exe = fs.read(fs.files()[main_path])
        _, image, relocations = mz_parts(exe)
        languages[language] = {'sourceMainSha256': hashlib.sha256(exe).hexdigest(),
                               **patch(manifest, image, relocations)}
    output = port / 'web/netplay/native-pause-overlay.json'
    output.write_text(json.dumps({'schema': 1, 'game': game, 'languages': languages}, indent=2) + '\n')
    print(output, {lang: len(row['code']) // 2 for lang, row in languages.items()})
