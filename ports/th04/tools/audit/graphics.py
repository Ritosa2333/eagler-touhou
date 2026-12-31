"""Compare TH04 page-flip GVRAM and the completed scan separately.

Only the audit emulator writes graphics.bin. No images, register values or
reference state enter Windows. The raw RGB4 metric always includes TRAM.
"""
import argparse
import json
from pathlib import Path
import struct

import numpy as np

from build_viewer import T4FRReader
from capture_stage import digest
from tram import END, FLIP, SCORE, START, ROWS

HEADER = struct.Struct('<7I16s48s')
ROW = 0x10000
FIELD = np.s_[16:384, 32:416]
PLANES = 4 * 400 * 80


def decode_page(data, params, dac):
    """TH04 programs one or two contiguous slave GDC partitions."""
    start, length, base2, length2 = struct.unpack_from('<4H', params)
    # Word addresses, 40 words per row. Low four bits aren't line counts.
    if (start % 40 or start >= 16000 or base2 or length >> 4 != 400-start//40
            or length2 >> 4 != start//40):
        raise ValueError('Unsupported GDC partition layout')
    if len(data) != PLANES:
        raise ValueError('Short graphics page')
    # PC-98 plane order B,R,G,E. DAC registers are G,R,B.
    indices = np.zeros((400, 640), dtype=np.uint8)
    for bit, plane in enumerate(np.frombuffer(data, np.uint8).reshape(4, 400, 80)):
        indices |= np.unpackbits(plane, axis=1) << bit
    colors = np.frombuffer(dac, np.uint8).reshape(16, 3)[:, [1, 0, 2]]
    if colors.max() > 15:
        raise ValueError('Expected a 4-bit analog palette')
    return colors[np.roll(indices, -start//40, axis=0)]


def read_probe(stream, wanted):
    flips, scans, lines = {}, {}, {}
    while raw := stream.read(HEADER.size):
        if len(raw) != HEADER.size:
            raise ValueError('Short graphics header')
        event, frame, scan, y, address, page, pending, params, dac = HEADER.unpack(raw)
        if event in (FLIP, SCORE):
            data = stream.read(PLANES)
            if len(data) != PLANES:
                raise ValueError('Short graphics page')
            if event == FLIP and frame in wanted:
                if frame in flips or page != pending:
                    raise ValueError('Duplicate or pending flip')
                flips[frame] = (scan, y, page, int.from_bytes(params[:2], 'little')//40,
                                decode_page(data, params, dac))
        elif event == END and frame in wanted:
            if frame in scans:
                raise ValueError('Duplicate scan')
            scans[frame] = scan
        elif event == ROW:
            # A subsequent CPU body can already be running during this scan.
            if y == 0:
                lines[scan] = []
            if scan in lines:
                if y != len(lines[scan]):
                    raise ValueError('Nonconsecutive scanlines')
                lines[scan].append((page, address//40, dac))
        elif event not in (START, 0, END, *ROWS):
            raise ValueError('Unknown graphics event')
    if flips.keys() != set(wanted) or scans.keys() != set(wanted):
        raise ValueError('Missing requested flip or scan')
    for frame in sorted(wanted):
        scan = scans[frame]
        rows = lines.get(scan, [])
        if len(rows) != 400:
            raise ValueError(f'Incomplete scan at frame {frame}')
        tick, y, page, start, pixels = flips[frame]
        yield dict(frame=frame, flip_scan=tick, flip_line=y, page=page,
                   start=start, completed_scan=scan, scanned_start=rows[0][1],
                   page_changes=[[j, row[0]] for j, row in enumerate(rows)
                                 if not j or row[0] != rows[j-1][0]],
                   dac_changes=[j for j in range(1, 400) if rows[j][2] != rows[j-1][2]]), pixels


def differences(a, b):
    return int(np.any(a[FIELD] != b[FIELD], axis=2).sum())


def inspect(capture, windows):
    meta = json.loads((capture/'capture.json').read_text())
    stage = meta['settings']['stage'] + 1
    probe = capture/'graphics.bin'
    if not meta['complete'] or digest(probe) != meta['graphics_sha256']:
        raise ValueError('Incomplete capture or graphics checksum mismatch')
    with probe.open('rb') as stream, \
            T4FRReader(capture/'oracle.t4fr', validate_rle=False) as oracle, \
            T4FRReader(windows, validate_rle=False) as port:
        if port.frame_keys != oracle.frame_keys:
            raise ValueError('Video frame keys differ')
        for row, page in read_probe(stream, meta['graph_frames']):
            native = oracle.get_frame(stage, row['frame']) >> 4
            win = port.get_frame(stage, row['frame']) >> 4
            row.update(scan_vs_windows=differences(native, win),
                       flip_vs_windows=differences(page, win),
                       flip_vs_scan=differences(page, native))
            yield row


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('windows', type=Path, help='Windows demo.t4fr for the same inputs')
    args = parser.parse_args()
    print(json.dumps(list(inspect(args.capture, args.windows)), indent=2))
