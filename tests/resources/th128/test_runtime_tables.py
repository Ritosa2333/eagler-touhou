import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'ports/th128/tools'))
import prepare_runtime_tables as tables


class RuntimeTablesTests(unittest.TestCase):
    def test_reject_unpinned_executable_before_writing(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(tables, 'PROJECT', Path(directory)):
            executable = Path(directory) / 'other.exe'
            executable.write_bytes(b'MZ')
            with self.assertRaisesRegex(ValueError, 'expected Japanese TH128'):
                tables.prepare(executable, '8')
            self.assertFalse((Path(directory) / 'local').exists())

    @patch('pefile.PE')
    def test_sound_binding_uses_loader_slot_and_signed_volume(self, pe):
        image = pe.return_value
        image.OPTIONAL_HEADER.ImageBase = 0x400000
        rows = bytearray(76 * 20)
        for index in range(76):
            struct.pack_into('<IIIII', rows, index * 20, 75 - index, 1, 0xabcdff9c, index % 2, 0)
        image.get_data.side_effect = lambda address, length: {
            (0xb1268, 1520): rows,
            (0xb185c, 4): struct.pack('<I', 0x4b2000),
            (0xb2000, 64): b'se_tan00.wav\0',
        }[address, length]
        sounds = tables.read_sound_bindings(b'')['sounds']
        self.assertEqual(sounds['74'], {'name': 'se_tan00.wav', 'volumeRaw': -100, 'sourceRow': 1,
                                        'waveIndex': 1, 'loop': True})
        self.assertFalse(sounds['75']['loop'])
        rows[20] = 75
        with self.assertRaisesRegex(ValueError, 'unexpected native sound table'):
            tables.read_sound_bindings(b'')

    @unittest.skipUnless(os.environ.get('TH128_BULLET_EXE'), 'requires Japanese TH128 1.00a')
    def test_runtime_profile_is_read_from_the_pinned_original_table(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(tables, 'PROJECT', Path(directory)):
            result = tables.prepare(os.environ['TH128_BULLET_EXE'], '8')
            runtime = Path(directory) / 'local/runtime'
            self.assertEqual(result['bytes'], 288)
            self.assertEqual(result['sourceAddress'], '0x004b2dd0')
            self.assertEqual((runtime / 'bullet-profile-8.bin').stat().st_size, 288)
            bindings = json.loads((runtime / 'sound-bindings.json').read_bytes())
        self.assertEqual(len(bindings['sounds']), 76)
        self.assertEqual(bindings['sounds']['38']['name'], 'se_item00.wav')
