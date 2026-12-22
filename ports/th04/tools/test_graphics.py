"""Synthetic PC-98 graphics probe. No retail data required."""
import io
from pathlib import Path
import struct
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent/'audit'))
from graphics import END, FLIP, HEADER, PLANES, ROW, decode_page, read_probe


def params(start):
    return struct.pack('<4H8x', start*40, (400-start)*16, 0, start*16)


class GraphicsTest(unittest.TestCase):
    def test_bit_order_and_roll(self):
        planes = bytearray(PLANES)
        planes[0] = planes[3*32000] = 0x80
        planes[32000+80] = planes[64000+80] = 0x01
        dac = bytearray(48)
        dac[27:30] = bytes([1, 2, 3])
        dac[18:21] = bytes([4, 5, 6])
        image = decode_page(planes, params(1), dac)
        self.assertEqual(list(image[399, 0]), [2, 1, 3])
        self.assertEqual(list(image[0, 7]), [5, 4, 6])
        self.assertEqual(image[0, 0].sum(), 0)

    def test_two_clocks(self):
        def event(kind, y, frame=5):
            page = int(y >= 70)
            return HEADER.pack(kind, frame, 9, y, ((y+3)%400)*40,
                               page, page, params(2), bytes(48))
        stream = b''.join(event(ROW, y) for y in range(70))
        stream += event(FLIP, 70) + bytes(PLANES)
        stream += b''.join(event(ROW, y, 6) for y in range(70, 400))
        stream += event(END, 400)
        (row, _), = read_probe(io.BytesIO(stream), [5])
        self.assertEqual((row['start'], row['scanned_start']), (2, 3))
        self.assertEqual(row['page_changes'], [[0, 0], [70, 1]])
        with self.assertRaises(ValueError):
            list(read_probe(io.BytesIO(stream[:-1]), [5]))
        with self.assertRaises(ValueError):
            list(read_probe(io.BytesIO(stream), [4]))

    def test_reject_short_or_unsupported_page(self):
        with self.assertRaises(ValueError):
            decode_page(bytes(100), params(0), bytes(48))
        with self.assertRaises(ValueError):
            decode_page(bytes(PLANES), bytes(16), bytes(48))
