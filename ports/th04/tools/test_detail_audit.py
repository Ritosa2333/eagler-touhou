"""Negative controls for opt-in PC-98 / Windows rendering observations."""
import io
import json
import tempfile
from contextlib import redirect_stdout
from pathlib import Path
import struct
import sys
import unittest
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parent/'audit'))
from detail_compare import (EVENT, LASER, HEADER, extend_probe, beams, dac_rgb, locate_column, native_calls,
                            retail_calls, tone4, unpack_events)


class DetailTest(unittest.TestCase):
    def test_fix_and_regression_do_not_cancel(self):
        from measure_fix import measure
        from capture_stage import digest
        from zmbv_reader import T4FRWriter
        with tempfile.TemporaryDirectory() as tmp:
            base,current,src=[Path(tmp)/tag for tag in ('before','now','oracle')]
            for folder in (base,current,src):
                folder.mkdir()
            for folder in (base,current):
                (folder/'input.jsonl').write_bytes(b'controls')
                (folder/'demo.jsonl').write_bytes(b'logic')
            (src/'stage.bin').write_bytes(b'plan')
            for folder,pixel in ((src,None),(base,0),(current,1)):
                img=np.zeros((400,640,3),dtype=np.uint8)
                name='oracle.t4fr' if folder==src else 'demo.t4fr'
                with T4FRWriter(folder/name,640,400) as writer:
                    writer.add_frame(6,0,img)
                    if pixel is not None:
                        img[0,pixel]=16
                    writer.add_frame(6,1,img)
            sha={k:digest(src/k) for k in ('stage.bin','oracle.t4fr')}
            meta=dict(oracle=dict(settings=dict(stage=5),frames=2),repeat=dict(sha256=sha))
            (base/'run.json').write_text(json.dumps(meta))
            (base/'summary.json').write_text(json.dumps(dict(logical_frames_affected=0)))
            (base/'visual.json').write_text(json.dumps([dict(frame=i,rgb4=i) for i in range(2)]))
            with redirect_stdout(io.StringIO()):
                measure(src,base,base,current)
            stats=json.loads((current/'delta.json').read_text())
            self.assertEqual([stats[k] for k in ('fixed','new','changed_frames','peak_new')],[1,1,1,1])
            (current/'input.jsonl').write_bytes(b'other')
            with self.assertRaisesRegex(ValueError,'inputs'):
                measure(src,base,base,current)

    def test_palette_order_and_ramp(self):
        self.assertEqual(dac_rgb(bytes([4,8,12])*16),bytes([8,4,12])*16)
        self.assertEqual(tone4([0,9,15],60),bytes([0,5,9]))
        self.assertEqual(tone4([0,9,15],162),bytes([10,13,15]))

    def test_checkpoint_sequence_and_terminal(self):
        def event(i,k):
            return EVENT.pack(i,k,100)+bytes(100)
        body=b''.join(event(0,k) for k in [1,2,3,4,5,6,7,9,8])
        tail=event(1,1)+event(1,2)
        self.assertEqual(len(list(unpack_events(io.BytesIO(body+tail),1,True))),1)
        for data in (body,body+tail[:-1],body[108:]+tail,body+tail+event(1,3)):
            with self.assertRaises(ValueError):
                list(unpack_events(io.BytesIO(data),1,True))

    def test_laser_slot_and_signed_fields(self):
        buf=bytearray(48)
        buf[2]=10
        LASER.pack_into(buf,24,2,-12,200,1,36,40,8,96,5,4)
        self.assertEqual(beams(buf),{1:[2,-12,200,1,36,40,8,96,5,4]})

    def test_submitted_line_and_observed_column(self):
        line=struct.pack('<HHhhh',0xe313,0x1100,383,16,44)
        self.assertEqual(retail_calls([(14,line)],0x11000)[1],native_calls([[11,4,704,896,6768,16]])[1])
        img=np.zeros((400,640),dtype=np.uint16)
        img[16:384,43]=4095
        self.assertEqual(locate_column(img,44,16,383),43)
        img[16:384,45]=4095
        self.assertIsNone(locate_column(img,44,16,383))
        self.assertIsNone(locate_column(img,1,16,383))

    def test_extend_centres_and_previous_clear(self):
        raw=bytearray(HEADER.size+65536+256)
        dg=memoryview(raw)[HEADER.size:]
        dg[0x1a66],dg[0xbcba]=3,20
        for slot in (238,239):
            addr=0x5a22+26*slot
            dg[addr]=1
            struct.pack_into('<hh',dg,addr+2,99*16,177*16)
        event=[10,10,0,1840,3344,0,0,16]  # pat 0, 32x48, centre 131,193
        for prev,events,expected in (((2,0,0),[event],True),((2,0,1),[event],False),
                                      ((2,0,0),[],False),((3,0,0),[event],False),
                                      ((2,0,0),[event,[14,0]],False),
                                      ((2,0,0),[event,[14,1],event],True)):
            data={'checks':{}}
            extend_probe(data,raw,{'events':events},prev)
            self.assertEqual(data['checks'].get('extend',False),expected)
            if expected:
                self.assertEqual(data['extend'][2],[[239,0,131,193,True],[238,0,131,193,False]])

    def test_wave_arguments(self):
        args=struct.pack('<HHHHHHhh',0x2fb6,0x2100,117,2,78,132,64,175)
        calls=retail_calls([(13,args)],0x11000)
        self.assertEqual(calls[0][0][:4],[132,175,64,4])
        self.assertEqual(calls[3],[[2,117,78]])

    def test_bomb_mask_is_not_entrance_mask(self):
        events=[(22,struct.pack('<HH',ret,4)) for ret in (0x5559,0x7e66)]
        self.assertEqual(retail_calls(events,0)[4],[4])


if __name__=='__main__':
    unittest.main()
