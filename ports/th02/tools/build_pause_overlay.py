from pathlib import Path
import json
import os
import struct
import sys

PORT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PORT.parents[1] / 'common/families/pc98'))
from pause_overlay import assemble, build


def disk(language):
    manifest = json.loads((PORT / 'web/local-patch.json').read_text())
    return Path(os.environ['TH02_SOURCE_WEB']) / manifest['disks'][language]['file'], manifest


def patch(manifest, image, relocations):
    cs = manifest['codeSegment']
    insert = manifest['insert'] + manifest['gap']
    origin = insert - cs * 16
    hook = cs * 16 + manifest['entries']['pause_hook'] + 9
    delay = struct.unpack_from('<H', image, 0xbca9)[0]
    assert image[cs*16+0x10e:cs*16+0x111] == bytes.fromhex('e8ae10')
    assert image[cs*16+0x13b:cs*16+0x13f] == bytes.fromhex('1e68da02')
    before = bytes(image[hook:hook+3])
    assert before[0] == 0xe8 and (hook + 3 + struct.unpack_from('<h', before, 1)[0]) & 0xffff == 0xb9e2

    def variant(vote):
        code = assemble(PORT / 'patches/net-pause.asm', vote=vote, PATCH_ORG=origin, DELAY_SEGMENT=delay)
        size = (len(code) + 15) & ~15
        assert origin + size < 65536 and code.count(b'NPRST02!') == 1
        extra = []
        for offset in (0x1c8, 0x1de):
            call = b'\x9a' + struct.pack('<HH', offset, delay)
            assert code.count(call) == 1
            extra.append(insert + code.index(call) + 3)
        return {'bytes': size, 'code': code.hex(), 'extraRelocations': extra,
                'restartResult': origin + code.index(b'NPRST02!') + 8}

    return {'codeSegment': cs, 'dataSegment': manifest['dataSegment'], 'insert': insert,
            'hook': hook, 'before': before.hex(), **variant(False), 'vote': variant(True)}


if __name__ == '__main__':
    build(PORT, 2, disk, 'HUMAROKU/MAIN.EXE', patch)
