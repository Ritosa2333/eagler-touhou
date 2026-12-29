import importlib
import os
import unittest


class EnemyDrop410ProbeTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get('TH128_BULLET_EXE'), 'pinned original EXE opt-in')
    def test_actual410_changes_only_base_drop_word_without_clearing_additional_drops(self):
        report = importlib.import_module('enemy_drop410_probe').probe(os.environ['TH128_BULLET_EXE'])
        self.assertEqual(report['executable']['sha256'], report['executable']['sha256After'])
        self.assertFalse(report['apiReturnsAssigned'])
        self.assertEqual(len(report['cases']), 8)
        for sample in report['cases']:
            self.assertEqual(sample['stop'], {'reason': 'boundary', 'address': '0x0041c52c'})
            self.assertEqual(sample['afterWords'][0], sample['value'] & 0xffffffff)
            self.assertEqual(sample['afterWords'][1:], sample['beforeWords'][1:])


if __name__ == '__main__':
    unittest.main()
