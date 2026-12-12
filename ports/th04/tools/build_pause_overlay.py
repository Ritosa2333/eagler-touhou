from pathlib import Path
import json
import os
import sys

PORT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PORT.parents[1] / 'common/families/pc98'))
from pause_overlay import assemble, build


def disk(language):
    suffix = '-jp' if language == 'jp' else ''
    manifest = json.loads((PORT / f'web/patch{suffix}.json').read_text())
    return Path(os.environ['TH04_SOURCE_WEB']) / f'th04-coop{suffix}.hdi.gz', manifest


def patch(manifest, image, relocations):
    cs = manifest['code_segment']
    start, size = 0xb2cf, 0x11f
    code = assemble(PORT / 'patches/net-pause.asm', PATCH_ORG=start - cs * 16,
                    PAUSE_STATE=manifest['native_pause_cs_offset'])
    before = bytes(image[start:start+size])
    assert len(code) <= size and before[:4] == bytes.fromhex('558bec56') and before[-1] == 0xc3
    return {'codeSegment': cs, 'dataSegment': manifest['data_segment'], 'replace': start,
            'before': before.hex(), 'code': code.hex(),
            'removeRelocations': [offset for offset in relocations if start <= offset < start + size]}


if __name__ == '__main__':
    build(PORT, 4, disk, 'GENSO/MAIN.EXE', patch)
