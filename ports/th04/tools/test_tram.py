"""Synthetic display-timing controls. No game data required."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent/'audit'))
from capture_stage import digest
from tram import END, FLIP, RECORD, ROWS, SCORE, START, compare_graze, export_clock, inspect_records


def stream(scans=(63,64,286), changed=0, skip=None, rate=32):
    def event(kind, frame, clock, line, value):
        return RECORD.pack(kind,frame,clock,line,(clock//32)%4,clock%32,
                           rate,line//16*80,bytes([value])*192)
    for i,t in enumerate(scans):
        for kind in (START, FLIP, SCORE):
            yield event(kind,i,t-1,400,i)
        for line in ROWS:
            if line != skip:
                yield event(line,0xffffffff,t,line,i+changed)
        yield event(END,i,t,400,i)


class TramTest(unittest.TestCase):
    def test_sampling_and_blanking(self):
        scans,stats=inspect_records(b''.join(stream(changed=1)),3)
        self.assertEqual(scans,[63,64,286])
        for row in stats.values():
            self.assertEqual(row,dict(equal_flip=0,different=3,same_as_next=2,other=0,last=1))

    def test_graze_uses_page_flip_instead_of_scan(self):
        data=bytearray(b''.join(stream(scans=(63,))))
        for i,code in enumerate((0x0256,0x0256,0x2157,0x2057,0x2357)):
            offset=RECORD.size+32+64+12+i*4
            data[offset:offset+2]=code.to_bytes(2,'little')
        def compare(value):
            return compare_graze(data, [json.dumps(dict(type='stage_init')),
                                       json.dumps(dict(type='frame',frame=0,stage_graze=value))])
        self.assertEqual(compare(103)['mismatches'],0)
        self.assertEqual(compare(104)['first'],[(0,103,104)])

    def test_partial_or_misordered(self):
        raw=b''.join(stream())
        for data in (raw[:-1],raw[:-RECORD.size],b''.join(stream(skip=148)),
                     b''.join(stream(rate=31)),b''.join(stream(scans=(63,64,60)))):
            with self.assertRaises(ValueError):
                inspect_records(data,3)

    def test_clock_independent_of_text_and_validated(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/'stage.bin').write_bytes(b'plan')
            path=root/'display.clock'
            for changed in (0,1):
                (root/'tram.bin').write_bytes(b''.join(stream(changed=changed)))
                meta=dict(complete=True,tram=1,frames=3,settings=dict(video=1,stage=1),
                          tram_sha256=digest(root/'tram.bin'),
                          sha256={'stage.bin':digest(root/'stage.bin')})
                (root/'capture.json').write_text(json.dumps(meta))
                export_clock(root,path)
                self.assertEqual(path.read_bytes(),b'T4CLK1 2 3 63\n2 222\n')
            (root/'stage.bin').write_bytes(b'other')
            with self.assertRaises(ValueError):
                export_clock(root,path)
