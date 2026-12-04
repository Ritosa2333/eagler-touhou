"""Prepare th075 image replacements and verify font character coverage."""
import json
import struct
import sys
from pathlib import Path

from PIL import Image
from fontTools.ttLib import TTFont


def build(job_path):
    root = Path(job_path).resolve().parent
    job = json.loads(Path(job_path).read_text(encoding='utf-8'))
    for item in job['images']:
        with Image.open(root / item['input']) as image:
            if image.width > 8192 or image.height > 8192:
                raise ValueError('TH075 image exceeds dimension limit')
            rgba = image.convert('RGBA')
            (root / item['output']).write_bytes(
                struct.pack('<II', *rgba.size) + rgba.tobytes('raw', 'BGRA'))
    font_path = Path(job['font'])
    with TTFont(font_path, fontNumber=0) as font:
        cmap = font.getBestCmap()
    missing = sorted({ord(g['character']) for g in job['glyphs']} - cmap.keys())
    if missing:
        raise ValueError('Missing language glyphs: ' + ','.join(hex(c) for c in missing))


if __name__ == '__main__':
    build(sys.argv[1])
