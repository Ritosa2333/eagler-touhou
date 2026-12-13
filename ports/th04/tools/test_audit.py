"""Negative controls for the instruction-boundary audit. No retail assets required."""
import copy
import json
import struct
import tempfile
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent/'audit'))
from compare import BULLET, FIELDS, HEADER, SIZE, compare, decode
from build_viewer import changed
from capture_stage import digest, encode, replay, verify_repeat, unpack_plan


class AuditTest(unittest.TestCase):
    def setUp(self):
        self.row = {k:0 for k in FIELDS}
        self.row['bullets'] = [[234,1,0,5376,768,36,28,46,27,0,0,54]]
        self.row.update(enemies=[],sparks=[],shots=[],items=[],midboss=[],shot_laser=[])
        self.port = copy.deepcopy(self.row)

    def test_slot_and_coordinate(self):
        self.port['bullets'][0][3] += 1
        self.assertEqual(list(compare(self.row,self.port)),[('bullet.x',234,5376,5377)])

    def test_pattern_not_confused_with_pool(self):
        self.port['bullets'][0][-1] = 0
        self.assertEqual(list(compare(self.row,self.port)),[('bullet.patnum',234,54,0)])

    def test_missing_bullet(self):
        self.port['bullets'].clear()
        self.assertEqual(next(compare(self.row,self.port))[:2],('bullet.presence',234))

    def test_missing_field(self):
        del self.port['ring_p']
        with self.assertRaises(ValueError):
            list(compare(self.row,self.port))

    def test_duplicate_slot(self):
        self.port['bullets'] *= 2
        with self.assertRaises(ValueError):
            list(compare(self.row,self.port))

    def test_hit_and_midboss(self):
        self.row.update(shots=[[67,2,5,0,1,3,4,40,6]],midboss=[[0,255,0,4,5,6,7,0]])
        self.port.update(shots=[[67,2,5,0,1,3,4,38,6]],midboss=[[0,255,0,4,5,6,7,-6]])
        self.assertEqual(list(compare(self.row,self.port)),
                         [('shot.patnum',67,40,38),('midboss.hp',0,0,-6)])

    def test_item_and_laser(self):
        self.row.update(items=[[31,1,-9,0,1,2,3,4,1]],shot_laser=[[0,1,256,4,5,6]])
        self.assertEqual([r[:2] for r in compare(self.row,self.port)],
                         [('item.presence',31),('shot_laser.presence',0)])

    def test_rng_and_input(self):
        self.port.update(input_key_det=32,ring_p=1)
        self.assertEqual([x[0] for x in compare(self.row,self.port)],['input_key_det','ring_p'])

    def test_frame_zero_and_signed_objects(self):
        raw=bytearray(SIZE)
        HEADER.pack_into(raw,0,1,1,0xacf7,32,1,0x40000)
        raw[HEADER.size+0x538a]=1
        raw[HEADER.size+0xba89]=5
        raw[-256:-245]=b'HUMAConfig\0'
        raw[-256+62]=1
        BULLET.pack_into(raw,HEADER.size+0x5a22+439*26,1,3,-34,4,-50,65,12,145,0,2,76)
        row=decode(raw,1,1)
        self.assertEqual((row['type'],row['frame'],row['input_key_det'],row['input_shift']),('frame',0,32,1))
        self.assertEqual(row['bullets'],[[439,1,3,-34,4,-50,65,12,145,0,2,76]])
        with self.assertRaises(ValueError):
            decode(raw,1,2)
        with self.assertRaises(ValueError):
            decode(raw[:-1],1,1)

    def test_single_stage_boundary(self):
        raw=bytearray(SIZE)
        HEADER.pack_into(raw,0,1,1,0xacf7,32,1,0x40000)
        dg=memoryview(raw)[HEADER.size:-256]
        dg[0x538a]=1
        dg[0xba89]=5
        raw[-256:-245]=b'HUMAConfig\0'
        dg[0x5392]=2
        with self.assertRaises(ValueError):
            decode(raw,1,1,single=True)
        raw[-256+17]=1
        dg[0xbcd0]=dg[0xbcd8]=1
        struct.pack_into('<hh4xhhhBBH4xh',dg,0x53ca,300,200,-3,4,-2,132,5,12,90)
        struct.pack_into('<BBhhhh',dg,0x9594+150,1,3,50,20,108,-8)
        row=decode(raw,1,1,single=True)
        self.assertEqual(row['boss_state'],[[0,5,12,300,200,-3,4,-2,132,90]])
        self.assertEqual(row['circles'],[[15,1,3,288,64,108,-8]])
        other=copy.deepcopy(row)
        other['boss_state'][0][7]=3
        other['next_stage']=0
        other['circles'][0][5]=116
        self.assertEqual(list(compare(row,other)),[('next_stage',None,1,0),
                         ('boss.hp',0,-2,3),('circle.radius',15,108,116)])

    def test_standalone_plan_and_replay(self):
        settings=dict(stage=6,rank=4,player=1,shot=0,lives=3,bombs=2,power=1,turbo=1,seed=19)
        self.assertEqual(encode(settings,[0,0x70],True)[44:],struct.pack('<HH',0,112))
        for bad in (dict(rank=1),dict(stage=7),dict(turbo=0)):
            with self.assertRaises(ValueError):
                encode({**settings,**bad},[32],False)
        for keys in ([],[0x400]):
            with self.assertRaises(ValueError):
                encode(settings,keys,False)
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'control.rpy'
            buf=bytearray(340)
            buf[:8]=struct.pack('<4sI',b'RPY ',1)
            buf[54]=1
            struct.pack_into('<I',buf,316,77)
            path.write_bytes(buf+struct.pack('<IHH4sII',2,32,64,b'TST4',1,1))
            cfg,keys=replay(path,1)
            self.assertEqual((cfg['seed'],cfg['shot'],keys),(77,1,[32,64]))
            with self.assertRaises(ValueError):
                replay(path,0)
            path.write_bytes(buf+struct.pack('<I',2))
            with self.assertRaises(ValueError):
                replay(path,1)

    def test_repeated_capture_rejects_changed_video(self):
        with tempfile.TemporaryDirectory() as tmp:
            roots=[Path(tmp)/name for name in ('a','b')]
            for folder in roots:
                folder.mkdir()
                for name in ['stage.bin','oracle.bin','oracle.t4fr','complete.bin']:
                    (folder/name).write_bytes(name.encode())
                meta=dict(complete=True,settings=dict(stage=6,video=1),revision='test',
                          sha256={'stage.bin':digest(folder/'stage.bin')},frames=2,quit=0,fast=True)
                (folder/'capture.json').write_text(json.dumps(meta))
            self.assertEqual(verify_repeat(*roots)['stage'],7)
            (roots[1]/'oracle.t4fr').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError,'oracle.t4fr'):
                verify_repeat(*roots)

    def test_plan_rejects_truncation_wrong_stage_and_wrong_count(self):
        cfg=dict(stage=6,rank=4,player=1,shot=0,lives=6,bombs=6,power=128,turbo=1,seed=771)
        plan=encode(cfg,[32,65,0],True)
        self.assertEqual(unpack_plan(plan,6),(cfg,[32,65,0]))
        for data,stage in [(plan[:-1],6),(plan[:-2],6),(plan,4),(plan+b'00',6)]:
            with self.assertRaises(ValueError):
                unpack_plan(data,stage)

    def test_gengetsu_update_address_is_relocated(self):
        raw=bytearray(SIZE)
        ds=0x33340
        HEADER.pack_into(raw,0,7,1,0xacf7,32,0,ds)
        dg=memoryview(raw)[HEADER.size:-256]
        dg[0x538a]=1
        dg[0xba89]=5
        raw[-256:-245]=b'HUMAConfig\0'
        raw[-256+17]=dg[0x5394]=6
        dg[0xbcde]=1
        struct.pack_into('<HH',dg,0xbcd0,0xc7da,0x25a9)
        struct.pack_into('<hh4xhhhBBH4xh',dg,0x53ca,3072,1536,0,0,-9,128,0,0,0)
        self.assertEqual(decode(raw,7,1,single=True)['boss_state'],[[0,0,0,3072,1536,0,0,-9,128,0]])
        dg[0xbcde]=0
        self.assertFalse(decode(raw,7,1,single=True)['boss_state'])
        dg[0xbcde]=1
        dg[0xbcd0]+=1
        self.assertFalse(decode(raw,7,1,single=True)['boss_state'])
        dg[0xbcd8]=dg[0xbcd0]
        dg[0xbcd9:0xbcdc]=dg[0xbcd1:0xbcd4]
        self.assertTrue(decode(raw,7,1,single=True)['boss_state'])

    def test_terminal_is_part_of_repeat(self):
        with tempfile.TemporaryDirectory() as tmp:
            roots=[Path(tmp)/name for name in ('first','second')]
            for folder in roots:
                folder.mkdir()
                for name in ['stage.bin','oracle.bin','complete.bin','terminal.bin']:
                    (folder/name).write_bytes(name.encode())
                meta=dict(complete=True,settings=dict(stage=6,video=0),revision='test',
                          sha256={'stage.bin':digest(folder/'stage.bin')},frames=2,quit=509,fast=True)
                (folder/'capture.json').write_text(json.dumps(meta))
            self.assertEqual(verify_repeat(*roots)['quit'],509)
            (roots[1]/'terminal.bin').write_bytes(b'wrong exit')
            with self.assertRaisesRegex(ValueError,'terminal.bin'):
                verify_repeat(*roots)

    def test_raw_versus_dac(self):
        a=np.array([[[255,239,239],[255,239,239]]],dtype=np.uint8)
        b=np.array([[[255,238,238],[255,255,255]]],dtype=np.uint8)
        self.assertEqual(changed(a,b).tolist(),[[True,True]])
        self.assertEqual(changed(a,b,240).tolist(),[[False,True]])


if __name__=='__main__':
    unittest.main()
