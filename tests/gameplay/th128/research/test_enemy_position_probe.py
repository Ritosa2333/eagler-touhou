import importlib
import os
import unittest
class EnemyPositionProbeTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get('TH128_BULLET_EXE'),'original exe opt-in')
    def test_actual301_initialization_and_complete_mode4_interpolator_returns(self):
        report=importlib.import_module('enemy_position_probe').probe(os.environ['TH128_BULLET_EXE'])
        self.assertEqual(report['executable']['sha256'],report['executable']['sha256After'])
        self.assertEqual(len(report['initializationCases']),6)
        self.assertEqual(len(report['stepCases']),8)
        self.assertTrue(all(case['stop']['reason']=='returned' for case in report['stepCases']))
        self.assertTrue(all(case['stop']['address']=='0x0041c52c' for case in report['initializationCases']))
if __name__=='__main__':unittest.main()
