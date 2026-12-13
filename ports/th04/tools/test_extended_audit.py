"""Checks for opt-in TH04 stage traces. Uses synthetic states only."""
import copy
from pathlib import Path
import struct
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent/'audit'))
from capture_stage import unpack_plan
from compare import FIELDS, LASER, STAGE_FIELDS, boss_private, compare, extended_state, pools
from route_matrix import routes
from run_stage import valid_exit


class ExtendedAudit(unittest.TestCase):
    def setUp(self):
        self.dg = bytearray(65536)

    def row(self, stage=6):
        row = {k:0 for k in FIELDS+STAGE_FIELDS}
        row.update({p[0]:[] for p in pools(True,True)})
        row.update(extended_state(self.dg,stage,True,2,False))
        return row

    def test_enemy_laser_both_slots_and_stale_bytes(self):
        self.assertEqual(LASER.size,24)
        for i in (0,1):
            LASER.pack_into(self.dg,0x42f0+24*i,1,-16,640,8,2,3,9,32,4,2)
        native = self.row()
        win = copy.deepcopy(native)
        win['enemy_lasers'][1][-2] += 1
        self.assertEqual(list(compare(native,win)),[('enemy_laser.radius',1,4,5)])
        self.dg[0x42f0] = 0
        self.assertEqual(self.row()['enemy_lasers'],native['enemy_lasers'][1:])

    def test_last_cross_and_safety_circle(self):
        struct.pack_into('<BBhh8xH4xh',self.dg,0xb204+30*26,17,32,16,80,1,-2)
        struct.pack_into('<Bxhh8xhhh4xB',self.dg,0xb204+31*26,1,224,201,0,16,80,8)
        native = self.row()
        self.assertEqual(native['chase_crosses'],[[30,17,32,16,80,1,-2]])
        self.assertEqual(native['safety_circle'],[[0,1,192,185,0,16,80,8]])
        win = copy.deepcopy(native)
        win['chase_crosses'][0][5] = 65
        self.assertEqual(list(compare(native,win)),[('chase_cross.age',30,1,65)])
        self.assertFalse(self.row(5)['chase_crosses'])

    def test_private_signs_words_and_missing_fields(self):
        self.dg[0x53dd] = 254
        struct.pack_into('<H',self.dg,0x46fa,768)
        native = self.row(3)
        win = copy.deepcopy(native)
        win['boss_private']['mode'] = -2
        self.assertFalse(list(compare(native,win)))
        win['boss_private']['moveFrame'] = 0
        self.assertEqual(list(compare(native,win)),[('boss_private.moveFrame',0,768,0)])
        del win['boss_private']['moveFrame']
        self.assertEqual(list(compare(native,win)),[('boss_private.moveFrame',0,768,None)])

    def test_shared_counter_alias(self):
        self.dg[0x46ae] = 7
        self.dg[0x53df] = 2
        mugetsu = boss_private(self.dg,7,2,False)
        self.assertEqual((mugetsu['turns'],mugetsu['lane']),(7,2))
        self.dg[0xbcde] = 1
        self.assertEqual(boss_private(self.dg,7,2,False)['turns'],2)
        self.assertNotIn('turns',boss_private(self.dg,7,9,False))
        self.assertEqual(extended_state(self.dg,7,False,2,False)['boss_private'],{})

    def test_route_coverage_and_inputs(self):
        entries = list(routes())
        self.assertEqual(len(entries),len({r.name for r in entries}))
        self.assertEqual({(r.rank,r.player,r.shot) for r in entries},
                         {(rank,p,s) for rank in range(5) for p in range(2) for s in range(2)})
        for route in entries:
            settings,keys = unpack_plan(route.plan(),route.stage-1)
            self.assertEqual(len(keys),route.frames)
            self.assertEqual(settings['shot'],route.shot)
            self.assertFalse(any(keys))

    def test_ending_codes(self):
        for stage,code in [(6,255),(5,254),(6,254),(7,253),(1,0)]:
            self.assertTrue(valid_exit(stage,code))
        for stage,code in [(6,0),(5,255),(1,254),(6,253),(7,255)]:
            self.assertFalse(valid_exit(stage,code))
