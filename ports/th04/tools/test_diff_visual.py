#!/usr/bin/env python3
"""Offline tests for the dual-side visual diff engine.

    python -m unittest discover -s tools -p test_diff_visual.py -v

Everything here is synthetic: a hand-built minimal ZMBV encoder / RIFF AVI
writer exercises the reader (8bpp palette, 32bpp BGRA, motion vectors, XOR
blocks, zero-byte repeat chunks, OpenDML, DIB flip, 15/16bpp conversion), and
tiny T4FR streams drive the comparator's timing/visual/HUD classifications.
No game executable, DOSBox-X or retail asset is touched.
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import math
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

TOOLS = Path(__file__).resolve().parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import diff_visual as dv  # noqa: E402
import zmbv_reader as zr  # noqa: E402

WINDOW_WIDTH = 640
WINDOW_HEIGHT = 400
PLAYFIELD_HEIGHT = 368
PLAYFIELD_WIDTH = 384
VIDEO_BITS = {4: 8, 5: 16, 6: 16, 7: 24, 8: 32}
ZMBV_FOURCC = int.from_bytes(b"ZMBV", "little")


# ---------------------------------------------------------------------------
# Synthetic RIFF AVI + minimal ZMBV encoder (tests only)
# ---------------------------------------------------------------------------


def _u32(value: int) -> bytes:
    return struct.pack("<I", int(value) & 0xFFFFFFFF)


def _chunk(chunk_id: bytes, data: bytes) -> bytes:
    return chunk_id + _u32(len(data)) + data + (b"\0" if len(data) & 1 else b"")


def _list(form: bytes, payload: bytes) -> bytes:
    return b"LIST" + _u32(len(form) + len(payload)) + form + payload


def _stream_header(fcc_type: bytes, handler: bytes, scale: int, rate: int,
                   length: int, width: int, height: int) -> bytes:
    return struct.pack(
        "<4s4sIHHIIIIIIII4h",
        fcc_type, handler, 0, 0, 0, 0, int(scale), int(rate), 0, int(length),
        int(width * height * 4), 0, 0, 0, 0, 0, 0)


def write_synthetic_avi(path, chunks, *, width, height, fps=30.0, fmt=4,
                        palette=None, negative_height=True, extra_audio=False,
                        split_opendml=False):
    """Write a minimal RIFF AVI around pre-encoded video chunks (b"" = repeat)."""
    path = Path(path)
    microsec = int(round(1_000_000.0 / fps))
    streams = 2 if extra_audio else 1
    avih = struct.pack("<14I", microsec, 0, 0, 0, len(chunks), 0, streams, 0,
                       width, height, 0, 0, 0, 0)

    strl_parts = []
    if extra_audio:
        audio_strf = struct.pack("<HHIIHH", 1, 1, 44100, 88200, 2, 16)
        strl_parts.append(_list(b"strl", _chunk(
            b"strh", _stream_header(b"auds", b"\0\0\0\0", 1, 44100, 0, 1, 1))
            + _chunk(b"strf", audio_strf)))

    height_value = -height if negative_height else height
    video_strf = struct.pack("<IiiHHIIiiII", 40, width, height_value, 1,
                             VIDEO_BITS[fmt], ZMBV_FOURCC,
                             width * height * (VIDEO_BITS[fmt] // 8), 0, 0, 0, 0)
    if fmt == 4:
        table = np.zeros((256, 4), dtype=np.uint8)
        if palette is not None:
            given = np.asarray(palette, dtype=np.uint8)
            if given.ndim != 2 or given.shape[1] != 3 or given.shape[0] > 256:
                raise ValueError(f"palette must be (N<=256, 3), got {given.shape}")
            table[:given.shape[0], :3] = given
        video_strf += table.tobytes()
    strl_parts.append(_list(b"strl", _chunk(
        b"strh", _stream_header(b"vids", b"ZMBV", 1, int(round(fps)),
                                len(chunks), width, height))
        + _chunk(b"strf", video_strf)))
    hdrl = _list(b"hdrl", _chunk(b"avih", avih) + b"".join(strl_parts))

    video_index = 1 if extra_audio else 0
    chunk_id = f"{video_index:02d}dc".encode("ascii")
    movi = _list(b"movi", b"".join(_chunk(chunk_id, data) for data in chunks))

    if split_opendml:
        first_body = b"AVI " + hdrl + _list(b"movi", b"")
        second_body = b"AVIX" + movi
        data = (b"RIFF" + _u32(len(first_body)) + first_body
                + b"RIFF" + _u32(len(second_body)) + second_body)
    else:
        body = b"AVI " + hdrl + movi
        data = b"RIFF" + _u32(len(body)) + body
    path.write_bytes(data)


def shift_image(image: np.ndarray, dx: int, dy: int) -> np.ndarray:
    """Shift right/down by (dx, dy), zero-filling the exposed border."""
    out = np.zeros_like(image)
    height, width = image.shape[:2]
    iy0, iy1 = max(0, -dy), min(height, height - dy)
    ix0, ix1 = max(0, -dx), min(width, width - dx)
    if iy1 > iy0 and ix1 > ix0:
        out[iy0:iy1, ix0:ix1] = image[iy0 + dy:iy1 + dy, ix0 + dx:ix1 + dx]
    return out


class MiniZmbvEncoder:
    """Minimal spec-following ZMBV encoder (keyframe / motion / XOR / repeat)."""

    def __init__(self, width, height, fmt, block=(16, 16), palette=None):
        self.width = int(width)
        self.height = int(height)
        self.fmt = int(fmt)
        self.bw, self.bh = int(block[0]), int(block[1])
        self.bytes_per_pixel = {4: 1, 5: 2, 6: 2, 7: 3, 8: 4}[self.fmt]
        self.blocks_x = (self.width + self.bw - 1) // self.bw
        self.blocks_y = (self.height + self.bh - 1) // self.bh
        table = np.zeros((256, 3), dtype=np.uint8)
        if palette is not None:
            given = np.asarray(palette, dtype=np.uint8)
            if given.ndim != 2 or given.shape[1] != 3 or given.shape[0] > 256:
                raise ValueError(f"palette must be (N<=256, 3), got {given.shape}")
            table[:given.shape[0]] = given
        self.palette = table
        self.prev = None
        self.compressed = True
        self.compressor = None

    def _raw(self, frame):
        array = np.ascontiguousarray(np.asarray(frame))
        shape = ((self.height, self.width) if self.fmt == 4
                 else (self.height, self.width, self.bytes_per_pixel))
        if array.shape != shape:
            raise ValueError(f"raw frame shape {array.shape} != {shape}")
        if array.dtype != np.uint8:
            array = array.astype(np.uint8)
        return array

    def _shifted_block(self, image, x0, y0, block_w, block_h, dx, dy):
        shape = (block_h, block_w) + image.shape[2:]
        out = np.zeros(shape, dtype=image.dtype)
        iy0, iy1 = max(0, -(y0 + dy)), min(block_h, image.shape[0] - (y0 + dy))
        ix0, ix1 = max(0, -(x0 + dx)), min(block_w, image.shape[1] - (x0 + dx))
        if iy1 > iy0 and ix1 > ix0:
            out[iy0:iy1, ix0:ix1] = image[
                y0 + iy0 + dy:y0 + iy1 + dy, x0 + ix0 + dx:x0 + ix1 + dx]
        return out

    def keyframe(self, frame, *, compressed=True):
        array = self._raw(frame)
        header = bytes([1, 0, 1, 1 if compressed else 0, self.fmt, self.bw, self.bh])
        body = bytearray()
        if self.fmt == 4:
            body += self.palette.tobytes()
        body += array.tobytes()
        self.compressed = bool(compressed)
        self.compressor = zlib.compressobj(9)
        if compressed:
            payload = (self.compressor.compress(bytes(body))
                       + self.compressor.flush(zlib.Z_SYNC_FLUSH))
        else:
            payload = bytes(body)
        self.prev = array.copy()
        return header + payload

    def delta(self, frame, mv=(0, 0), force_xor=False):
        if self.prev is None:
            raise RuntimeError("delta before keyframe")
        array = self._raw(frame)
        motion = np.zeros((self.blocks_y, self.blocks_x, 2), dtype=np.uint8)
        xor_parts = []
        for byi in range(self.blocks_y):
            y0 = byi * self.bh
            block_h = min(self.bh, self.height - y0)
            for bxi in range(self.blocks_x):
                x0 = bxi * self.bw
                block_w = min(self.bw, self.width - x0)
                target = array[y0:y0 + block_h, x0:x0 + block_w]
                shifted = self._shifted_block(
                    self.prev, x0, y0, block_w, block_h, mv[0], mv[1])
                has_xor = bool(force_xor) or not np.array_equal(target, shifted)
                if has_xor:
                    xor_parts.append(np.bitwise_xor(target, shifted).tobytes())
                motion[byi, bxi, 0] = ((mv[0] << 1) | int(has_xor)) & 0xFF
                motion[byi, bxi, 1] = (mv[1] << 1) & 0xFF
        table_bytes = self.blocks_y * self.blocks_x * 2
        mv_bytes = (table_bytes + 3) & ~3
        stream = (motion.tobytes() + bytes(mv_bytes - table_bytes)
                  + b"".join(xor_parts))
        if self.compressed:
            payload = (self.compressor.compress(stream)
                       + self.compressor.flush(zlib.Z_SYNC_FLUSH))
        else:
            payload = stream
        self.prev = array.copy()
        return bytes([0]) + payload


# ---------------------------------------------------------------------------
# T4FR v1 reader/writer
# ---------------------------------------------------------------------------


class T4FRTests(unittest.TestCase):
    def test_raw_roundtrip_multi_segment_and_indexing(self):
        rng = np.random.default_rng(7)
        expected = {}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "raw.t4fr"
            with zr.T4FRWriter(path, 64, 48, codec=zr.T4FR_CODEC_RAW) as writer:
                for segment in (1, 2):
                    for frame in range(3):
                        if frame == 0:
                            image = np.full((48, 64, 3), 17 * segment, dtype=np.uint8)
                        else:
                            image = rng.integers(0, 256, (48, 64, 3), dtype=np.uint8)
                        writer.add_frame(segment, frame, image)
                        expected[(segment, frame)] = image
            with zr.T4FRReader(path) as reader:
                self.assertEqual((reader.width, reader.height), (64, 48))
                self.assertEqual(reader.version, 1)
                self.assertEqual(reader.codec, zr.T4FR_CODEC_RAW)
                self.assertEqual(len(reader), 6)
                self.assertEqual(reader.segments(), [1, 2])
                self.assertEqual(reader.frames_in(2), [(2, 0), (2, 1), (2, 2)])
                for key, image in expected.items():
                    np.testing.assert_array_equal(reader[key], image)
                    np.testing.assert_array_equal(reader.get_frame(*key), image)
                np.testing.assert_array_equal(reader.frame_at(0), expected[(1, 0)])
                np.testing.assert_array_equal(reader[0], expected[(1, 0)])
                self.assertIn((2, 2), reader)
                self.assertNotIn((3, 0), reader)
                self.assertEqual(reader.get_entry(1, 0).size, 64 * 48 * 3)
                info = reader.info()
                self.assertEqual(info["codec"], "raw-rgb24")
                self.assertEqual(info["frames"], 6)
                self.assertEqual(reader.trailing_bytes, 0)
            with zr.T4FRReader(path) as reader:
                with self.assertRaises(KeyError):
                    reader.get_frame(9, 9)

    def test_rle_roundtrip_solid_noise_and_long_runs(self):
        rng = np.random.default_rng(11)
        height, width = 24, 64
        solid = np.empty((height, width, 3), dtype=np.uint8)
        solid[:] = (10, 20, 30)
        payload = zr.encode_t4fr_rle(solid)
        # One 1536-pixel run -> ceil(1536 / 255) = 7 quads, exercising the split.
        self.assertEqual(len(payload) // 4, math.ceil(width * height / 255))
        np.testing.assert_array_equal(zr.decode_t4fr_rle(payload, width, height), solid)

        stripes = np.zeros((height, width, 3), dtype=np.uint8)
        for row in range(height):
            stripes[row, :] = (row * 10 % 256, row * 20 % 256, 7)
        noisy = rng.integers(0, 256, (height, width, 3), dtype=np.uint8)
        frames = [solid, stripes, noisy]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "rle.t4fr"
            with zr.T4FRWriter(path, width, height, codec=zr.T4FR_CODEC_RLE) as writer:
                for index, image in enumerate(frames):
                    writer.add_frame(4, index, image)
            with zr.T4FRReader(path) as reader:
                self.assertEqual(reader.codec, zr.T4FR_CODEC_RLE)
                for index, image in enumerate(frames):
                    np.testing.assert_array_equal(reader.get_frame(4, index), image)

    def test_rle_validation_rejects_bad_payloads(self):
        with self.assertRaises(zr.T4FRError):
            zr.decode_t4fr_rle(b"\x01\x00\x00\x00", 2, 2)  # one pixel, expect four
        with self.assertRaises(zr.T4FRError):
            zr.decode_t4fr_rle(b"\x00\x00\x00\x00", 1, 1)  # zero-length run
        with self.assertRaises(zr.T4FRError):
            zr.decode_t4fr_rle(b"abc", 1, 1)  # not a multiple of four

    def test_reader_rejects_bad_header_and_truncated_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad_magic = Path(tmp) / "bad.t4fr"
            bad_magic.write_bytes(b"XXXX" + bytes(20))
            with self.assertRaises(zr.T4FRError):
                zr.T4FRReader(bad_magic)
            truncated = Path(tmp) / "truncated.t4fr"
            truncated.write_bytes(b"T4FR" + struct.pack("<IIIII", 1, 4, 4, 1, 0)
                                  + struct.pack("<iiII", 1, 0, 9999, 0))
            with self.assertRaises(zr.T4FRError):
                zr.T4FRReader(truncated)
            compact = Path(tmp) / "compact.t4fr"
            frame = np.array([[[1, 2, 3], [4, 5, 6], [7, 8, 9]],
                              [[10, 11, 12], [13, 14, 15], [16, 17, 18]]], np.uint8)
            rle = zr.encode_t4fr_rle(frame)
            compact.write_bytes(b"T4FR" + struct.pack("<BBHHI", 1, 1, 3, 2, 0) + bytes(10)
                                + struct.pack("<iiII", 1, 0, len(rle), 0) + rle)
            with zr.T4FRReader(compact) as reader:
                self.assertEqual((reader.width, reader.height), (3, 2))
                self.assertEqual(reader.header_layout, "compact-u16")
                np.testing.assert_array_equal(reader.get_frame(1, 0), frame)
            duplicate = Path(tmp) / "duplicate.t4fr"
            duplicate.write_bytes(b"T4FR" + struct.pack("<IIIII", 1, 1, 1, 0, 0)
                                  + struct.pack("<iiII", 1, 0, 3, 0) + b"abc"
                                  + struct.pack("<iiII", 1, 0, 3, 0) + b"def")
            with self.assertRaises(zr.T4FRError):
                zr.T4FRReader(duplicate)


# ---------------------------------------------------------------------------
# ZMBV AVI reader
# ---------------------------------------------------------------------------


class ZmbvAviTests(unittest.TestCase):
    def test_8bpp_motion_xor_repeat_and_extra_stream(self):
        rng = np.random.default_rng(21)
        width, height = 96, 64
        palette = rng.integers(0, 256, (256, 3), dtype=np.uint8)
        palette[0] = (24, 28, 40)
        palette[1] = (220, 60, 30)  # guarantees max > 63 so no 6-bit rescale
        indices0 = np.zeros((height, width), dtype=np.uint8)
        indices0[8:40, 10:50] = 1
        indices0[::7, :] = 2
        indices1 = shift_image(indices0, 2, 1)
        indices2 = rng.integers(0, 256, (height, width), dtype=np.uint8)
        indices4 = rng.integers(0, 256, (height, width), dtype=np.uint8)
        indices5 = rng.integers(0, 256, (height, width), dtype=np.uint8)
        chunks = []
        encoder = MiniZmbvEncoder(width, height, 4, block=(16, 16), palette=palette)
        chunks.append(encoder.keyframe(indices0))
        chunks.append(encoder.delta(indices1, mv=(2, 1)))       # motion copy only
        chunks.append(encoder.delta(indices2, force_xor=True))  # XOR only
        chunks.append(b"")                                      # 0-byte repeat
        # A second keyframe starts a fresh persistent zlib group mid-file.
        chunks.append(encoder.keyframe(indices4))
        chunks.append(encoder.delta(indices5, mv=(-3, 0), force_xor=True))
        expected = [palette[item]
                    for item in (indices0, indices1, indices2, indices2, indices4, indices5)]

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "8bpp.avi"
            write_synthetic_avi(path, chunks, width=width, height=height, fps=25.0,
                                fmt=4, palette=palette, extra_audio=True)
            with zr.ZmbvAviReader(path) as reader:
                self.assertEqual((reader.width, reader.height), (width, height))
                self.assertAlmostEqual(reader.fps, 25.0)
                self.assertEqual(reader.frame_count, 6)
                self.assertEqual(reader.stream_index, 1)  # audio is stream 0
                self.assertEqual(len(reader._keyframes), 2)
                self.assertTrue(reader.top_down)
                for index, image in enumerate(expected):
                    np.testing.assert_array_equal(reader.frame(index), image)
                # Backwards / random access must restart from the keyframe.
                np.testing.assert_array_equal(reader.frame(5), expected[5])
                np.testing.assert_array_equal(reader.frame(1), expected[1])
                np.testing.assert_array_equal(reader.frame(0), expected[0])
                info = reader.info()
                self.assertEqual(info["fourcc"], "ZMBV")
                self.assertEqual(info["keyframes"], 2)
                self.assertFalse(info["opendml"])

    def test_32bpp_bgra_opendml_and_dib_flip(self):
        rng = np.random.default_rng(31)
        width, height = 80, 48

        def bgra(rgb):
            out = np.empty(rgb.shape[:2] + (4,), dtype=np.uint8)
            out[:, :, 0] = rgb[:, :, 2]
            out[:, :, 1] = rgb[:, :, 1]
            out[:, :, 2] = rgb[:, :, 0]
            out[:, :, 3] = 255
            return out

        rgb0 = rng.integers(0, 256, (height, width, 3), dtype=np.uint8)
        rgb1 = shift_image(rgb0, 4, 0)
        rgb2 = rng.integers(0, 256, (height, width, 3), dtype=np.uint8)
        raw0, raw1, raw2 = bgra(rgb0), bgra(rgb1), bgra(rgb2)

        encoder = MiniZmbvEncoder(width, height, 8, block=(16, 16))
        chunks = [
            encoder.keyframe(raw0, compressed=False),  # uncompressed keyframe
            encoder.delta(raw1, mv=(4, 0)),            # uncompressed MV delta
            encoder.delta(raw2, force_xor=True),       # uncompressed XOR delta
            b"",
        ]
        expected = [rgb0, rgb1, rgb2, rgb2]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "32bpp_opendml.avi"
            write_synthetic_avi(path, chunks, width=width, height=height, fps=30.0,
                                fmt=8, negative_height=True, split_opendml=True)
            with zr.ZmbvAviReader(path) as reader:
                self.assertTrue(reader.opendml)
                self.assertEqual(reader.frame_count, 4)
                for index, image in enumerate(expected):
                    np.testing.assert_array_equal(reader.frame(index), image)

            pos_height = Path(tmp) / "32bpp_positive_biheight.avi"
            write_synthetic_avi(pos_height, chunks, width=width, height=height,
                                fmt=8, negative_height=False)
            with zr.ZmbvAviReader(pos_height) as reader:
                self.assertEqual(reader.height, height)
                for index, image in enumerate(expected):
                    np.testing.assert_array_equal(reader.frame(index), image)

    def test_8bpp_delta_palette_inside_compressed_stream(self):
        rng = np.random.default_rng(61)
        width, height = 48, 32
        block = 16
        blocks_x, blocks_y = width // block, height // block
        palette0 = rng.integers(0, 256, (256, 3), dtype=np.uint8)
        palette1 = rng.integers(0, 256, (256, 3), dtype=np.uint8)
        indices = [rng.integers(0, 256, (height, width), dtype=np.uint8) for _ in range(3)]

        def delta_stream(previous, current):
            motion = bytearray()
            xor = bytearray()
            for byi in range(blocks_y):
                for bxi in range(blocks_x):
                    y0, x0 = byi * block, bxi * block
                    motion += bytes([1, 0])  # dx=0, dy=0, has_xor=1
                    block_xor = previous[y0:y0 + block, x0:x0 + block] ^ \
                        current[y0:y0 + block, x0:x0 + block]
                    xor += block_xor.tobytes()
            padding = ((len(motion) + 3) & ~3) - len(motion)
            return bytes(motion) + bytes(padding) + bytes(xor)

        compressor = zlib.compressobj()
        keyframe = bytes([1, 0, 1, 1, 4, block, block])
        keyframe += compressor.compress(palette0.tobytes() + indices[0].tobytes())
        keyframe += compressor.flush(zlib.Z_SYNC_FLUSH)
        delta_palette = bytes([2])  # ZMBV_DELTAPAL
        delta_palette += compressor.compress(
            palette1.tobytes() + delta_stream(indices[0], indices[1]))
        delta_palette += compressor.flush(zlib.Z_SYNC_FLUSH)
        delta_plain = bytes([0])
        delta_plain += compressor.compress(delta_stream(indices[1], indices[2]))
        delta_plain += compressor.flush(zlib.Z_SYNC_FLUSH)

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "delta_palette.avi"
            write_synthetic_avi(path, [keyframe, delta_palette, delta_plain],
                                width=width, height=height, fmt=4, palette=palette0)
            with zr.ZmbvAviReader(path) as reader:
                np.testing.assert_array_equal(reader.frame(0), palette0[indices[0]])
                np.testing.assert_array_equal(reader.frame(1), palette1[indices[1]])
                np.testing.assert_array_equal(reader.frame(2), palette1[indices[2]])

    def test_8bpp_palette_ahead_of_zlib_stream(self):
        rng = np.random.default_rng(51)
        width, height = 48, 32
        palette = rng.integers(0, 256, (256, 3), dtype=np.uint8)
        indices = rng.integers(0, 256, (height, width), dtype=np.uint8)
        compressor = zlib.compressobj()
        payload = (compressor.compress(indices.tobytes())
                   + compressor.flush(zlib.Z_SYNC_FLUSH))
        chunk = bytes([1, 0, 1, 1, 4, 16, 16]) + palette.tobytes() + payload
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "palette_first.avi"
            write_synthetic_avi(path, [chunk], width=width, height=height,
                                fmt=4, palette=palette)
            with zr.ZmbvAviReader(path) as reader:
                np.testing.assert_array_equal(reader.frame(0), palette[indices])
                self.assertTrue(any("palette" in note for note in reader.decode_warnings))

    def test_15_and_16_bpp_conversion(self):
        rng = np.random.default_rng(41)
        width, height = 32, 16
        rgb = rng.integers(0, 256, (height, width, 3), dtype=np.uint8)
        red5 = rgb[:, :, 0].astype(np.uint16) >> 3
        green6 = rgb[:, :, 1].astype(np.uint16) >> 2
        green5 = rgb[:, :, 1].astype(np.uint16) >> 3
        blue5 = rgb[:, :, 2].astype(np.uint16) >> 3
        cases = {
            5: (red5 << 10) | (green5 << 5) | blue5,
            6: (red5 << 11) | (green6 << 5) | blue5,
        }

        def expand5(value):
            value = value.astype(np.uint8)
            return (value << 3) | (value >> 2)

        expected = {
            5: np.stack([expand5(red5), expand5(green5), expand5(blue5)], axis=2),
            6: np.stack([expand5(red5),
                         ((green6.astype(np.uint8) << 2) | (green6.astype(np.uint8) >> 4)),
                         expand5(blue5)], axis=2),
        }
        for fmt, values in cases.items():
            raw = values.astype("<u2").view(np.uint8).reshape(height, width, 2)
            encoder = MiniZmbvEncoder(width, height, fmt, block=(16, 16))
            chunk = encoder.keyframe(raw, compressed=False)
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / f"bpp{fmt}.avi"
                write_synthetic_avi(path, [chunk], width=width, height=height, fmt=fmt)
                with zr.ZmbvAviReader(path) as reader:
                    np.testing.assert_array_equal(reader.frame(0), expected[fmt])


# ---------------------------------------------------------------------------
# diff_visual pipeline
# ---------------------------------------------------------------------------


PALETTE = np.array([
    (24, 28, 40),
    (210, 64, 32),
    (60, 180, 120),
    (240, 240, 240),
], dtype=np.uint8)

# Palette used by the drift / DEMO PLAY scenarios.  Index 3 is a TX_YELLOW
# (R >= 200, G >= 200, B <= 48) so the blink detector sees real tram colours.
SCENE_PALETTE = np.array([
    (16, 20, 30),     # 0 background
    (34, 40, 54),     # 1 grid
    (210, 64, 32),    # 2 red sprite / bullet
    (240, 240, 40),   # 3 TX_YELLOW "DEMO PLAY" text
    (60, 180, 200),   # 4 blue-ish bullet
    (240, 240, 240),  # 5 white
], dtype=np.uint8)
YELLOW_INDEX = 3


def write_t4fr(path, frames, *, segment=1, codec=zr.T4FR_CODEC_RLE):
    with zr.T4FRWriter(path, WINDOW_WIDTH, WINDOW_HEIGHT, codec=codec) as writer:
        for frame, image in enumerate(frames):
            writer.add_frame(segment, frame, image)


def namespace(tmp: Path, **overrides) -> argparse.Namespace:
    args = dict(
        port_t4fr=tmp / "port.t4fr",
        sim_avi=None,
        trace=None,
        sim_t4fr=tmp / "sim.t4fr",
        out_dir=tmp / "out",
        segment=None,
        rgb_tol=24,
        global_thresh=0.015,
        local_thresh=0.25,
        max_events=30,
        demo_blink_mask="auto",
    )
    args.update(overrides)
    return argparse.Namespace(**args)


def quiet_run(args) -> dict:
    with contextlib.redirect_stdout(io.StringIO()):
        return dv.run(args)


def run_diff(tmp: Path, **overrides) -> dict:
    return quiet_run(namespace(tmp, **overrides))


def timing_indices(frame_index: int) -> np.ndarray:
    indices = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH), dtype=np.uint8)
    x = 40 + (frame_index * 20) % 280
    indices[60:300, x:x + 20] = 1
    return indices


# ---------------------------------------------------------------------------
# Drift / DEMO PLAY scenario builders
# ---------------------------------------------------------------------------

DEMO_BLINK_BAR = (192, 208, 160, 200)  # TX_YELLOW "DEMO PLAY" glyph block
DEMO_RED_BLOCK = (192, 208, 240, 264)  # non-yellow content inside the same box


def drift_indices(index: int) -> np.ndarray:
    """Fast-moving sprites: one frame of slip is far above both thresholds."""
    indices = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH), dtype=np.uint8)
    indices[16:384:64, :] = 1
    for k in range(6):
        x = 40 + ((index * 37 + k * 71) % 340)
        y = 40 + ((index * 11 + k * 53) % 300)
        indices[y:y + 24, x:x + 24] = (2, 4, 5)[k % 3]
    return indices


def demo_indices(index: int, *, blink: bool = False,
                 red_in_box: bool = False) -> np.ndarray:
    """Demo-play screen: static grid, fast sprites, optional blink / box content.

    The moving blocks stay clear of the ``DEMO PLAY`` box (``y=192..207``) so a
    blink-on/off difference is the only thing in that TRAM strip.
    """
    indices = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH), dtype=np.uint8)
    indices[16:384:64, :] = 1
    for k in range(6):
        x = 40 + ((index * 37 + k * 71) % 340)
        if k < 3:
            y = 32 + ((index * 11 + k * 47) % 130)
        else:
            y = 216 + ((index * 13 + k * 41) % 130)
        indices[y:y + 24, x:x + 24] = (2, 4, 5)[k % 3]
    if blink:
        y0, y1, x0, x1 = DEMO_BLINK_BAR
        indices[y0:y1, x0:x1] = YELLOW_INDEX
    if red_in_box:
        y0, y1, x0, x1 = DEMO_RED_BLOCK
        indices[y0:y1, x0:x1] = 2
    return indices


def write_avi_from_indices(path, indices_list, *, fps=30.0):
    """Encode an 8bpp ZMBV AVI from palette indices (keyframe + deltas)."""
    encoder = MiniZmbvEncoder(WINDOW_WIDTH, WINDOW_HEIGHT, 4, block=(64, 64),
                              palette=SCENE_PALETTE)
    chunks = [encoder.keyframe(indices_list[0])]
    for item in indices_list[1:]:
        chunks.append(encoder.delta(item))
    write_synthetic_avi(path, chunks, width=WINDOW_WIDTH, height=WINDOW_HEIGHT,
                        fps=fps, fmt=4, palette=SCENE_PALETTE)


def write_trace(path, frames, *, fps=30.0, video_start=0.0, demo=None,
                demo_key="demo_num", stage=3):
    """Recorder-style trace: session, optional stage_init, per-frame host times."""
    rows = [{"type": "session", "schema_version": 3}]
    if video_start is not None:
        rows[0]["video_start_host_seconds"] = float(video_start)
    if demo is not None:
        stage_init = {"type": "stage_init", "segment": 1, "frame": 0,
                      "stage": stage, "host_seconds": 0.0, "schema_version": 3,
                      "demo_stage": stage if demo else 0}
        stage_init[demo_key] = int(demo)
        rows.append(stage_init)
    for frame in frames:
        rows.append({"type": "frame", "segment": 1, "frame": int(frame),
                     "host_seconds": frame / fps})
    path.write_text("\n".join(json.dumps(row) for row in rows) + "\n", encoding="utf-8")


class DiffVisualTests(unittest.TestCase):
    def test_identical_streams_produce_no_events(self):
        def scene(index):
            indices = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH), dtype=np.uint8)
            indices[80:120, 60 + index * 24:84 + index * 24] = 2
            indices[250:280, 300:360] = 3
            return PALETTE[indices]

        frames = [scene(index) for index in range(6)]
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_t4fr(tmp / "port.t4fr", frames, codec=zr.T4FR_CODEC_RAW)
            write_t4fr(tmp / "sim.t4fr", frames)
            summary = run_diff(tmp)
            self.assertEqual(summary["summary"]["events"], 0)
            self.assertEqual(summary["summary"]["matched_frames"], 6)
            self.assertEqual(summary["summary"]["visual_frames"], 0)
            self.assertEqual(summary["summary"]["timing_frames"], 0)
            self.assertTrue((tmp / "out" / "visual_diff_report.md").exists())
            self.assertTrue((tmp / "out" / "visual_diff_summary.json").exists())
            data = json.loads((tmp / "out" / "visual_diff_summary.json").read_text("utf-8"))
            self.assertEqual(data["events"], [])
            self.assertEqual(data["summary"]["events"], 0)
            self.assertFalse((tmp / "out" / "events").exists()
                             and any((tmp / "out" / "events").iterdir()))

    def test_single_frame_drop_is_timing_event_via_avi_alignment(self):
        fps = 30.0
        port_indices = [timing_indices(index) for index in range(40)]
        sim_indices = ([timing_indices(index) for index in range(33)]
                       + [timing_indices(index - 1) for index in range(33, 41)])
        port_frames = [PALETTE[item] for item in port_indices]
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_t4fr(tmp / "port.t4fr", port_frames, codec=zr.T4FR_CODEC_RAW)
            encoder = MiniZmbvEncoder(WINDOW_WIDTH, WINDOW_HEIGHT, 4,
                                      block=(64, 64), palette=PALETTE)
            chunks = [encoder.keyframe(sim_indices[0])]
            for item in sim_indices[1:]:
                chunks.append(encoder.delta(item, force_xor=True))
            write_synthetic_avi(tmp / "sim.avi", chunks, width=WINDOW_WIDTH,
                                height=WINDOW_HEIGHT, fps=fps, fmt=4, palette=PALETTE)
            trace_rows = [{"type": "session", "schema_version": 3,
                           "video_start_host_seconds": 0.0}]
            for frame in range(len(port_frames)):
                trace_rows.append({"type": "frame", "segment": 1, "frame": frame,
                                   "host_seconds": frame / fps})
            (tmp / "trace.jsonl").write_text(
                "\n".join(json.dumps(row) for row in trace_rows) + "\n", encoding="utf-8")

            summary = run_diff(tmp, sim_avi=tmp / "sim.avi", trace=tmp / "trace.jsonl",
                               sim_t4fr=None)
            self.assertEqual(summary["summary"]["visual_events"], 0)
            binding = summary["alignment"]["segments"]["1"]
            self.assertEqual(binding["locked_offset"], 0)
            self.assertGreaterEqual(binding["confidence"], 0.5)
            self.assertEqual(binding["anchor_source"], "session.video_start_host_seconds")
            self.assertEqual(binding["sweep_range"], [-30, 30])
            # The drop shows up as a 1-frame timing offset first ...
            event = summary["events"][0]
            self.assertEqual(event["kind"], "timing_1frame")
            self.assertEqual(event["shift"], 1)
            self.assertEqual((event["frame_start"], event["frame_end"]), (33, 34))
            self.assertEqual(event["frame_count"], 2)
            self.assertIsNotNone(event["png"])
            self.assertTrue((tmp / "out" / event["png"]).exists())
            # ... and is then absorbed by the drift tracker, openly recorded.
            drift = summary["segments"][0]["drift"]
            self.assertTrue(drift["tracking"])
            self.assertEqual(drift["adjustments"], 1)
            self.assertEqual(drift["final_offset"], 1)
            self.assertEqual(drift["log"], [[35, 1]])

    def test_local_sprite_shift_is_one_local_event(self):
        def scene(sprite_x):
            image = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH, 3), dtype=np.uint8)
            image[:] = (20, 24, 34)
            image[16:384:64, :] = (45, 55, 70)
            image[:, 32:416:64] = (45, 55, 70)
            if sprite_x is not None:
                image[100:124, sprite_x:sprite_x + 24] = (250, 200, 40)
            return image

        sim_frames = [scene(120 if 8 <= index < 18 else None) for index in range(24)]
        port_frames = [scene(136 if 8 <= index < 18 else None) for index in range(24)]
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_t4fr(tmp / "port.t4fr", port_frames)
            write_t4fr(tmp / "sim.t4fr", sim_frames)
            summary = run_diff(tmp)
            self.assertEqual(summary["summary"]["events"], 1)
            event = summary["events"][0]
            self.assertEqual(event["kind"], "visual_diff")
            self.assertEqual(event["subkind"], "local_sprite_or_fx")
            self.assertEqual((event["frame_start"], event["frame_end"]), (8, 17))
            self.assertEqual(event["frame_count"], 10)
            self.assertEqual(tuple(event["bbox"]), (120, 100, 159, 123))
            self.assertLess(event["peak_global_frac"], 0.015)
            self.assertGreater(event["peak_local32_frac"], 0.25)
            self.assertIsNotNone(event["png"])
            png = tmp / "out" / event["png"]
            self.assertTrue(png.exists())
            with Image.open(png) as image:
                self.assertEqual(image.size, (1280, 882))
            report = (tmp / "out" / "visual_diff_report.md").read_text("utf-8")
            self.assertIn("local_sprite_or_fx", report)
            self.assertIn(event["id"], report)
            data = json.loads((tmp / "out" / "visual_diff_summary.json").read_text("utf-8"))
            self.assertEqual(len(data["events"]), 1)
            self.assertEqual(data["events"][0]["png"], event["png"])
            self.assertEqual(tuple(data["events"][0]["bbox"]), (120, 100, 159, 123))

    def test_full_playfield_tint_is_global_event(self):
        base = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH, 3), dtype=np.uint8)
        base[:] = (20, 24, 34)
        base[40:360, 60:600] = (60, 70, 90)
        base[120:200, 200:400] = (180, 60, 40)
        sim_frames = [base.copy() for _ in range(6)]
        port_frames = []
        for _ in range(6):
            image = base.copy()
            playfield = image[16:384, 32:416].astype(np.int16) + 40
            image[16:384, 32:416] = np.clip(playfield, 0, 255).astype(np.uint8)
            port_frames.append(image)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_t4fr(tmp / "port.t4fr", port_frames)
            write_t4fr(tmp / "sim.t4fr", sim_frames)
            summary = run_diff(tmp)
            self.assertEqual(summary["summary"]["visual_events"], 1)
            self.assertEqual(summary["summary"]["timing_events"], 0)
            event = summary["events"][0]
            self.assertEqual(event["kind"], "visual_diff")
            self.assertEqual(event["subkind"], "global_bg_or_fade")
            self.assertGreaterEqual(event["peak_global_frac"], 0.08)
            self.assertEqual(event["frame_count"], 6)

    def test_hud_only_difference_does_not_raise_playfield_alarm(self):
        base = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH, 3), dtype=np.uint8)
        base[:] = (22, 26, 36)
        base[16:384, 32:416] = (40, 44, 58)
        sim_frames = [base.copy() for _ in range(6)]
        port_frames = []
        for index in range(6):
            image = base.copy()
            if index >= 1:
                image[300:336, 500:536] = (255, 255, 255)  # HUD-only change
            port_frames.append(image)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_t4fr(tmp / "port.t4fr", port_frames)
            write_t4fr(tmp / "sim.t4fr", sim_frames)
            summary = run_diff(tmp)
            self.assertEqual(summary["summary"]["events"], 0)
            self.assertEqual(summary["summary"]["visual_frames"], 0)
            self.assertEqual(summary["summary"]["timing_frames"], 0)
            self.assertEqual(summary["summary"]["matched_frames"], 6)
            segment = summary["segments"][0]
            self.assertEqual(segment["peak_global_frac"], 0.0)
            self.assertEqual(segment["hud"]["frames_above"], 5)
            self.assertGreater(segment["hud"]["peak_local32_frac"], 0.25)
            report = (tmp / "out" / "visual_diff_report.md").read_text("utf-8")
            self.assertIn("HUD", report)

    def test_cli_rejects_two_simulators(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            argv = ["--port-t4fr", str(tmp / "port.t4fr"),
                    "--sim-avi", str(tmp / "a.avi"), "--trace", str(tmp / "t.jsonl"),
                    "--sim-t4fr", str(tmp / "sim.t4fr"),
                    "--out-dir", str(tmp / "out")]
            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    dv.main(argv)


# ---------------------------------------------------------------------------
# Sliding AVI drift tracking (+3 frames over a long capture)
# ---------------------------------------------------------------------------


class DriftTrackingTests(unittest.TestCase):
    TOTAL = 320
    # Extra repeated AVI frames make the simulator run progressively slower than
    # the host clock: +1 frame after 100, +2 after 200, +4 after 250.
    REPEATS = {100: 1, 200: 1, 250: 2}

    def _sim_indices(self) -> list[np.ndarray]:
        order: list[np.ndarray] = []
        for index in range(self.TOTAL):
            order.append(drift_indices(index))
            for _ in range(self.REPEATS.get(index, 0)):
                order.append(drift_indices(index))
        for spare in range(1, 10):
            order.append(drift_indices(self.TOTAL + spare))
        return order

    def _run(self, tmp: Path) -> dict:
        port_frames = [SCENE_PALETTE[drift_indices(index)]
                       for index in range(self.TOTAL)]
        write_t4fr(tmp / "port.t4fr", port_frames)
        write_avi_from_indices(tmp / "sim.avi", self._sim_indices())
        write_trace(tmp / "trace.jsonl", range(self.TOTAL))
        return run_diff(tmp, sim_avi=tmp / "sim.avi", trace=tmp / "trace.jsonl",
                        sim_t4fr=None)

    def test_gradual_avi_drift_is_tracked_without_fake_visual_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp)

            overall = summary["summary"]
            self.assertEqual(overall["visual_frames"], 0)
            self.assertEqual(overall["visual_events"], 0)
            self.assertLessEqual(overall["timing_frames"], 12)
            self.assertGreaterEqual(overall["matched_frames"], self.TOTAL - 12)

            drift = summary["segments"][0]["drift"]
            self.assertTrue(drift["tracking"])
            self.assertEqual(drift["final_offset"], 4)
            self.assertEqual(drift["adjustments"], 4)
            self.assertEqual(summary["segments"][0]["drift_offset"], 4)
            self.assertEqual(summary["segments"][0]["drift_adjustments"], 4)
            frames = [frame for frame, _ in drift["log"]]
            offsets = [offset for _, offset in drift["log"]]
            self.assertEqual(offsets, [1, 2, 3, 4])
            self.assertEqual(frames, sorted(frames))
            self.assertTrue(100 < frames[0] <= 106, frames)
            self.assertTrue(200 < frames[1] <= 206, frames)
            self.assertEqual(frames[2], 251)  # |shift| == 2 and clean: immediate
            self.assertTrue(251 <= frames[3] <= 256, frames)

            data = json.loads((tmp / "out" / "visual_diff_summary.json").read_text("utf-8"))
            stored = data["segments"][0]["drift"]
            self.assertEqual(stored["final_offset"], 4)
            self.assertEqual(stored["log"], drift["log"])
            report = (tmp / "out" / "visual_diff_report.md").read_text("utf-8")
            self.assertIn("长时间轴与闪烁", report)
            self.assertIn("漂移跟踪", report)
            self.assertIn("251→+3", report)

    def test_direct_t4fr_mode_never_drifts(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            frames = [SCENE_PALETTE[drift_indices(index)] for index in range(8)]
            write_t4fr(tmp / "port.t4fr", frames)
            write_t4fr(tmp / "sim.t4fr", frames)
            summary = run_diff(tmp)
            drift = summary["segments"][0]["drift"]
            self.assertFalse(drift["tracking"])
            self.assertEqual(drift["adjustments"], 0)
            self.assertEqual(drift["final_offset"], 0)

    def test_missing_session_anchor_falls_back_to_wide_sweep(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            total = 140
            port_frames = [SCENE_PALETTE[drift_indices(index)] for index in range(total)]
            write_t4fr(tmp / "port.t4fr", port_frames)
            sim_indices = []
            for index in range(total + 4):
                sim_indices.append(drift_indices(index))
                if index == 60:
                    sim_indices.append(drift_indices(index))
            write_avi_from_indices(tmp / "sim.avi", sim_indices)
            write_trace(tmp / "trace.jsonl", range(total), video_start=None)
            summary = run_diff(tmp, sim_avi=tmp / "sim.avi", trace=tmp / "trace.jsonl",
                               sim_t4fr=None)
            binding = summary["alignment"]["segments"]["1"]
            self.assertEqual(binding["anchor_source"], "first_frame_host_seconds")
            self.assertEqual(binding["sweep_range"], [-60, 60])
            self.assertEqual(summary["summary"]["visual_events"], 0)
            self.assertEqual(summary["segments"][0]["drift_offset"], 1)


# ---------------------------------------------------------------------------
# DEMO PLAY hardware-blink phase masking
# ---------------------------------------------------------------------------


class DemoPlayBlinkTests(unittest.TestCase):
    TOTAL = 32

    def _run(self, tmp: Path, *, demo, port_blink, sim_blink, mode="auto",
             red_in_box=False, use_avi=True) -> dict:
        port_frames = [SCENE_PALETTE[demo_indices(index, blink=port_blink(index),
                                                red_in_box=red_in_box)]
                       for index in range(self.TOTAL)]
        write_t4fr(tmp / "port.t4fr", port_frames)
        if use_avi:
            sim_indices = [demo_indices(index, blink=sim_blink(index))
                           for index in range(self.TOTAL)]
            write_avi_from_indices(tmp / "sim.avi", sim_indices)
            write_trace(tmp / "trace.jsonl", range(self.TOTAL), demo=demo)
            return run_diff(tmp, sim_avi=tmp / "sim.avi", trace=tmp / "trace.jsonl",
                            sim_t4fr=None, demo_blink_mask=mode)
        sim_frames = [SCENE_PALETTE[demo_indices(index, blink=sim_blink(index))]
                      for index in range(self.TOTAL)]
        write_t4fr(tmp / "sim.t4fr", sim_frames)
        return run_diff(tmp, demo_blink_mask=mode)

    def test_demo_segment_blink_phase_is_masked(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=1,
                                port_blink=lambda index: index % 2 == 0,
                                sim_blink=lambda index: index % 2 == 1)
            segment = summary["segments"][0]
            self.assertTrue(segment["demo_blink"]["active"])
            self.assertEqual(segment["demo_blink"]["demo_value"], 1)
            self.assertEqual(segment["demo_blink_masked_frames"], self.TOTAL)
            self.assertEqual(summary["summary"]["visual_events"], 0)
            self.assertEqual(summary["summary"]["matched_frames"], self.TOTAL)
            data = json.loads((tmp / "out" / "visual_diff_summary.json").read_text("utf-8"))
            self.assertEqual(data["segments"][0]["demo_blink"]["masked_frames"], self.TOTAL)
            self.assertEqual(data["config"]["demo_blink_mask"], "auto")
            report = (tmp / "out" / "visual_diff_report.md").read_text("utf-8")
            self.assertIn("DEMO PLAY", report)
            self.assertIn("闪烁相位掩码帧", report)

    def test_blink_is_reported_when_masking_is_off(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=1,
                                port_blink=lambda index: index % 2 == 0,
                                sim_blink=lambda index: index % 2 == 1,
                                mode="off")
            segment = summary["segments"][0]
            self.assertFalse(segment["demo_blink"]["active"])
            self.assertEqual(segment["demo_blink_masked_frames"], 0)
            self.assertEqual(summary["summary"]["visual_events"], 1)
            event = summary["events"][0]
            self.assertEqual(event["kind"], "visual_diff")
            self.assertFalse(event["blink_masked"])
            x0, y0, x1, y1 = event["bbox"]
            self.assertEqual((y0, y1), (192, 207))
            self.assertEqual((x0, x1), (160, 199))

    def test_non_demo_segment_keeps_the_blink_difference(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=0,
                                port_blink=lambda index: index % 2 == 0,
                                sim_blink=lambda index: index % 2 == 1)
            segment = summary["segments"][0]
            self.assertFalse(segment["demo_blink"]["active"])
            self.assertEqual(segment["demo_blink"]["demo_value"], 0)
            self.assertEqual(segment["demo_blink_masked_frames"], 0)
            self.assertGreaterEqual(summary["summary"]["visual_events"], 1)

    def test_forced_masking_works_without_a_trace(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=None, use_avi=False,
                                port_blink=lambda index: index % 2 == 0,
                                sim_blink=lambda index: index % 2 == 1,
                                mode="on")
            segment = summary["segments"][0]
            self.assertTrue(segment["demo_blink"]["active"])
            self.assertIsNone(segment["demo_blink"]["demo_value"])
            self.assertEqual(segment["demo_blink_masked_frames"], self.TOTAL)
            self.assertEqual(summary["summary"]["visual_events"], 0)

    def test_non_yellow_content_inside_the_box_still_raises_an_event(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=1, red_in_box=True,
                                port_blink=lambda index: False,
                                sim_blink=lambda index: False,
                                mode="on")
            self.assertEqual(summary["summary"]["visual_events"], 1)
            event = summary["events"][0]
            self.assertEqual(event["kind"], "visual_diff")
            self.assertEqual(tuple(event["bbox"]), (240, 192, 263, 207))
            self.assertEqual(summary["segments"][0]["demo_blink_masked_frames"], 0)

    def test_blink_masking_keeps_non_yellow_differences(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            summary = self._run(tmp, demo=1, red_in_box=True,
                                port_blink=lambda index: index % 2 == 0,
                                sim_blink=lambda index: index % 2 == 1,
                                mode="on")
            segment = summary["segments"][0]
            self.assertEqual(segment["demo_blink_masked_frames"], self.TOTAL)
            self.assertEqual(summary["summary"]["visual_events"], 1)
            event = summary["events"][0]
            self.assertEqual(tuple(event["bbox"]), (240, 192, 263, 207))
            self.assertTrue(event["blink_masked"])

    def test_blink_detector_ignores_ambiguous_yellow_counts(self):
        def frame(count: int) -> np.ndarray:
            image = np.zeros((WINDOW_HEIGHT, WINDOW_WIDTH, 3), dtype=np.uint8)
            box = np.zeros((16, 144, 3), dtype=np.uint8)
            box.reshape(-1, 3)[:count] = (240, 240, 40)
            image[192:208, 144:288] = box
            return image

        on, off = frame(556), frame(0)
        ignore = dv.demo_play_blink_ignore(on, off)
        self.assertIsNotNone(ignore)
        self.assertEqual(ignore.sub.shape, (16, 144))
        self.assertEqual(int(ignore.sub.sum()), 556)
        self.assertEqual((ignore.y0, ignore.y1, ignore.x0, ignore.x1),
                         tuple(dv.DEMO_PLAY_BOX))
        # Reversed phase mismatch (port draws the text, simulator blinked off).
        self.assertEqual(int(dv.demo_play_blink_ignore(off, on).sub.sum()), 556)
        # Same phase, both off, and a too-small yellow count are all left alone.
        self.assertIsNone(dv.demo_play_blink_ignore(on, on))
        self.assertIsNone(dv.demo_play_blink_ignore(off, off))
        self.assertIsNone(dv.demo_play_blink_ignore(frame(15), off))
        # A blink can never hide non-yellow content inside the same box.
        mixed = on.copy()
        mixed[196:200, 250:270] = (210, 64, 32)
        masked = dv.measure(mixed, off, 24,
                            ignore=dv.demo_play_blink_ignore(mixed, off))
        self.assertGreater(masked.global_frac, 0.0)
        self.assertEqual(masked.bbox, (250, 196, 269, 199))
        unmasked = dv.measure(mixed, off, 24)
        self.assertGreater(unmasked.global_frac, masked.global_frac)

    def test_demo_flag_parsing_prefers_demo_then_demo_num(self):
        self.assertEqual(dv._demo_flag({"demo": 2, "demo_num": 1}), 2)
        self.assertEqual(dv._demo_flag({"demo_num": 3, "demo_stage": 4}), 3)
        self.assertEqual(dv._demo_flag({"demo_stage": 5}), 5)
        self.assertEqual(dv._demo_flag({"demo": None, "demo_num": 0}), 0)
        self.assertEqual(dv._demo_flag({"demo_num": "not-a-number"}), 0)
        self.assertEqual(dv._demo_flag({}), 0)

    def test_stage_init_supplies_demo_state_and_frame_zero_host_time(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            trace = tmp / "trace.jsonl"
            write_trace(trace, [1, 2], demo=1)
            loaded = dv.load_trace(trace)
            self.assertEqual(loaded["demos"], {1: 1})
            self.assertEqual(loaded["stage_init_rows"], 1)
            self.assertEqual(loaded["hosts"][1][0], 0.0)
            write_trace(trace, [1, 2], demo=2, demo_key="demo")
            self.assertEqual(dv.load_trace(trace)["demos"], {1: 2})


if __name__ == "__main__":
    unittest.main()
