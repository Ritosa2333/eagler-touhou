#!/usr/bin/env python3
"""Lossless frame readers for visual differential work (numpy + stdlib only).

Two independent readers share one output contract: RGB24 ``numpy`` frames as
``(height, width, 3)`` ``uint8`` arrays.  That lets the comparator walk the same
pixel space for both sides of the dual-side engine.

``T4FRReader``
    Native ``T4FR`` v1 captures written by the port.

``ZmbvAviReader``
    DOSBox-X lossless ``ZMBV`` (Zip Motion Blocks Video) AVI recordings,
    including OpenDML ``AVIX`` super-RIFF chunks for recordings above 1 GiB.

T4FR v1 layout, little endian::

    0   char[4]  "T4FR"
    4   u32      version (1)
    8   u32      width
    12  u32      height
    16  u32      codec  0 = raw RGB24, 1 = RGB24 RLE
    20  u32      reserved (0)
    then repeated frame records (16 bytes + payload)::

        i32 segment, i32 stage_frame, u32 payload_bytes, u32 flags, payload

RLE payload is a sequence of ``[count u8][R][G][B]`` quads, ``count`` in
``1..255``; a run above 255 pixels is split into several quads.  Runs are
decoded with one buffered ``numpy`` pass (``np.repeat``), never a Python loop.

Both readers index once and then seek: a 15 000-frame recording keeps only a
small key -> offset table in memory.  Decoded frames are cached (LRU) for the
handful of frames the comparator revisits.
"""
from __future__ import annotations

import bisect
import collections
import os
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Optional

import numpy as np

__all__ = [
    "T4FR_MAGIC",
    "T4FR_VERSION",
    "T4FR_CODEC_RAW",
    "T4FR_CODEC_RLE",
    "T4FRError",
    "T4FRFrame",
    "T4FRReader",
    "T4FRWriter",
    "encode_t4fr_rle",
    "decode_t4fr_rle",
    "ZmbvAviError",
    "ZmbvAviReader",
]

T4FR_MAGIC = b"T4FR"
T4FR_VERSION = 1
T4FR_CODEC_RAW = 0
T4FR_CODEC_RLE = 1
T4FR_HEADER_SIZE = 24

_T4FR_HEADER = struct.Struct("<4sIIIII")  # the canonical 24-byte layout
_T4FR_HEADER_COMPACT = struct.Struct("<4sBBHHI")  # tolerated variant, padded to 24
_T4FR_RECORD = struct.Struct("<iiII")


class T4FRError(ValueError):
    """Malformed or unsupported ``T4FR`` stream."""


class ZmbvAviError(ValueError):
    """Malformed or unsupported ``ZMBV`` AVI recording."""


# ---------------------------------------------------------------------------
# T4FR v1
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class T4FRFrame:
    """One indexed frame record; payload is read lazily."""

    segment: int
    stage_frame: int
    offset: int
    size: int
    flags: int


def decode_t4fr_rle(payload: bytes, width: int, height: int) -> np.ndarray:
    """Vectorized ``T4FR`` RGB24 RLE decode -> ``(height, width, 3)`` uint8."""
    pixels = int(width) * int(height)
    quads = np.frombuffer(payload, dtype=np.uint8)
    if quads.size == 0 or quads.size % 4:
        raise T4FRError(f"RLE payload size {quads.size} is not a multiple of 4")
    quads = quads.reshape(-1, 4)
    counts = quads[:, 0]
    if counts.min() == 0:
        raise T4FRError("RLE payload contains a zero-length run")
    total = int(counts.sum(dtype=np.int64))
    if total != pixels:
        raise T4FRError(f"RLE run total {total} != {width}x{height}={pixels}")
    # counts[i] repeats rgb[i]; reshape is exact and allocation-bounded.
    return np.repeat(quads[:, 1:4], counts, axis=0).reshape((int(height), int(width), 3))


def encode_t4fr_rle(frame: np.ndarray) -> bytes:
    """Vectorized ``T4FR`` RGB24 RLE encode (runs split at 255, row agnostic)."""
    arr = np.ascontiguousarray(frame, dtype=np.uint8)
    if arr.ndim != 3 or arr.shape[2] != 3:
        raise T4FRError(f"frame must be (h, w, 3), got {arr.shape}")
    flat = arr.reshape(-1, 3)
    n = flat.shape[0]
    if n == 0:
        return b""
    changed = np.any(flat[1:] != flat[:-1], axis=1) if n > 1 else np.zeros(0, bool)
    starts = np.empty(int(changed.sum()) + 1, dtype=np.int64)
    starts[0] = 0
    starts[1:] = np.flatnonzero(changed) + 1
    lengths = np.diff(np.append(starts, n))
    chunks = (lengths + 254) // 255
    rows = int(chunks.sum())
    run_idx = np.repeat(np.arange(lengths.size, dtype=np.int64), chunks)
    prior = np.repeat(np.cumsum(chunks) - chunks, chunks)
    chunk_j = np.arange(rows, dtype=np.int64) - prior
    counts = np.minimum(255, lengths[run_idx] - chunk_j * 255).astype(np.uint8)
    out = np.empty((rows, 4), dtype=np.uint8)
    out[:, 0] = counts
    out[:, 1:] = flat[starts[run_idx]]
    return out.tobytes()


class T4FRReader:
    """Random-access reader for the port's ``T4FR`` v1 frame stream.

    The header and the 16-byte record table are scanned exactly once; frame
    payloads are read on demand and decoded with buffered numpy operations.
    Returned arrays are cached and must be treated as read-only by callers.
    """

    def __init__(self, path, *, cache_size: int = 16, validate_rle: bool = True):
        self.path = Path(path)
        self.cache_size = max(0, int(cache_size))
        self.validate_rle = bool(validate_rle)
        self.header_layout = "u32"
        self.version = 0
        self.width = 0
        self.height = 0
        self.codec = 0
        self.reserved = 0
        self.trailing_bytes = 0
        self._index: dict[tuple[int, int], T4FRFrame] = {}
        self._order: list[tuple[int, int]] = []
        self._fh = open(self.path, "rb")
        self._cache: "collections.OrderedDict[tuple[int, int], np.ndarray]" = collections.OrderedDict()
        try:
            self._read_index()
        except BaseException:
            self._fh.close()
            raise

    # -- indexing ----------------------------------------------------------
    def _read_index(self) -> None:
        fh = self._fh
        file_size = os.fstat(fh.fileno()).st_size
        head = fh.read(T4FR_HEADER_SIZE)
        if len(head) < T4FR_HEADER_SIZE:
            raise T4FRError(f"{self.path}: file shorter than the 24-byte T4FR header")
        self.version, self.width, self.height, self.codec, self.reserved = self._parse_header(head)
        if self.codec not in (T4FR_CODEC_RAW, T4FR_CODEC_RLE):
            raise T4FRError(f"{self.path}: unsupported T4FR codec {self.codec}")
        position = T4FR_HEADER_SIZE
        while position + _T4FR_RECORD.size <= file_size:
            fh.seek(position)
            record = fh.read(_T4FR_RECORD.size)
            if len(record) < _T4FR_RECORD.size:
                break
            segment, stage_frame, payload_bytes, flags = _T4FR_RECORD.unpack(record)
            payload_offset = position + _T4FR_RECORD.size
            if payload_offset + payload_bytes > file_size:
                raise T4FRError(
                    f"{self.path}: truncated payload for frame {segment}:{stage_frame} "
                    f"at offset {payload_offset} ({payload_bytes} bytes declared, "
                    f"{file_size - payload_offset} available)"
                )
            key = (int(segment), int(stage_frame))
            if key in self._index:
                raise T4FRError(f"{self.path}: duplicate frame key {key}")
            entry = T4FRFrame(key[0], key[1], payload_offset, int(payload_bytes), int(flags))
            self._index[key] = entry
            self._order.append(key)
            position = payload_offset + payload_bytes
        self.trailing_bytes = file_size - position

    def _parse_header(self, head: bytes):
        magic, version, width, height, codec, reserved = _T4FR_HEADER.unpack(head)
        if (magic == T4FR_MAGIC and version == T4FR_VERSION
                and 0 < width <= 8192 and 0 < height <= 8192
                and codec in (T4FR_CODEC_RAW, T4FR_CODEC_RLE)):
            self.header_layout = "u32"
            return version, width, height, codec, reserved
        magic, version, codec, width, height, reserved = _T4FR_HEADER_COMPACT.unpack_from(head, 0)
        if (magic == T4FR_MAGIC and version == T4FR_VERSION
                and 0 < width <= 8192 and 0 < height <= 8192
                and codec in (T4FR_CODEC_RAW, T4FR_CODEC_RLE)):
            self.header_layout = "compact-u16"
            return version, width, height, codec, reserved
        if magic != T4FR_MAGIC:
            raise T4FRError(f"{self.path}: bad T4FR magic {magic!r}")
        raise T4FRError(
            f"{self.path}: unsupported T4FR header version={version} "
            f"{width}x{height} codec={codec}"
        )

    # -- lookups -----------------------------------------------------------
    def __len__(self) -> int:
        return len(self._order)

    def __contains__(self, key) -> bool:
        try:
            return self._key_of(key) in self._index
        except (TypeError, KeyError):
            return False

    def _key_of(self, key) -> tuple[int, int]:
        if isinstance(key, tuple) and len(key) == 2:
            return int(key[0]), int(key[1])
        if isinstance(key, (int, np.integer)):
            return self._order[int(key)]
        raise TypeError(f"frame key must be (segment, stage_frame) or an integer, got {key!r}")

    @property
    def frame_keys(self) -> list[tuple[int, int]]:
        return list(self._order)

    def segments(self) -> list[int]:
        return sorted({key[0] for key in self._order})

    def frames_in(self, segment: int) -> list[tuple[int, int]]:
        return sorted(key for key in self._order if key[0] == segment)

    def get_entry(self, segment: int, stage_frame: int) -> T4FRFrame:
        try:
            return self._index[(int(segment), int(stage_frame))]
        except KeyError:
            raise KeyError(f"no T4FR frame {segment}:{stage_frame} in {self.path}") from None

    # -- decoding ----------------------------------------------------------
    def _read_payload(self, entry: T4FRFrame) -> bytes:
        self._fh.seek(entry.offset)
        payload = self._fh.read(entry.size)
        if len(payload) != entry.size:
            raise T4FRError(f"{self.path}: short read at offset {entry.offset}")
        return payload

    def decode(self, entry: T4FRFrame) -> np.ndarray:
        payload = self._read_payload(entry)
        if self.codec == T4FR_CODEC_RAW:
            expected = self.width * self.height * 3
            if len(payload) != expected:
                raise T4FRError(
                    f"{self.path}: raw frame {entry.segment}:{entry.stage_frame} has "
                    f"{len(payload)} bytes, expected {expected}"
                )
            buffer = np.frombuffer(bytearray(payload), dtype=np.uint8)
            return buffer.reshape((self.height, self.width, 3))
        return decode_t4fr_rle(payload, self.width, self.height)

    def _remember(self, key: tuple[int, int], frame: np.ndarray) -> None:
        if not self.cache_size:
            return
        self._cache[key] = frame
        self._cache.move_to_end(key)
        while len(self._cache) > self.cache_size:
            self._cache.popitem(last=False)

    def get_frame(self, segment: int, stage_frame: int) -> np.ndarray:
        key = (int(segment), int(stage_frame))
        cached = self._cache.get(key)
        if cached is not None:
            self._cache.move_to_end(key)
            return cached
        frame = self.decode(self._index[key])
        self._remember(key, frame)
        return frame

    def frame_at(self, index: int) -> np.ndarray:
        return self.get_frame(*self._order[int(index)])

    def __getitem__(self, key) -> np.ndarray:
        if isinstance(key, tuple):
            return self.get_frame(key[0], key[1])
        return self.frame_at(int(key))

    def iter_frames(self, segment: Optional[int] = None) -> Iterator[tuple[tuple[int, int], np.ndarray]]:
        keys = self.frame_keys if segment is None else self.frames_in(segment)
        for key in keys:
            yield key, self.get_frame(*key)

    # -- lifecycle ---------------------------------------------------------
    def close(self) -> None:
        fh = getattr(self, "_fh", None)
        if fh is not None and not fh.closed:
            fh.close()

    def __enter__(self) -> "T4FRReader":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def info(self) -> dict:
        return {
            "path": str(self.path),
            "version": self.version,
            "header_layout": self.header_layout,
            "width": self.width,
            "height": self.height,
            "codec": "raw-rgb24" if self.codec == T4FR_CODEC_RAW else "rgb24-rle",
            "frames": len(self._order),
            "segments": self.segments(),
            "trailing_bytes": self.trailing_bytes,
        }


class T4FRWriter:
    """Writes ``T4FR`` v1 frames; handy for tests, fixtures and capture tools."""

    def __init__(self, path, width: int, height: int, *, codec: int = T4FR_CODEC_RLE):
        if codec not in (T4FR_CODEC_RAW, T4FR_CODEC_RLE):
            raise T4FRError(f"unsupported T4FR codec {codec}")
        self.path = Path(path)
        if self.path.parent != Path(""):
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self.width = int(width)
        self.height = int(height)
        self.codec = int(codec)
        self.frames_written = 0
        self._fh = open(self.path, "wb")
        self._fh.write(_T4FR_HEADER.pack(
            T4FR_MAGIC, T4FR_VERSION, self.width, self.height, self.codec, 0))

    def add_frame(self, segment: int, stage_frame: int, frame: np.ndarray, *, flags: int = 0) -> None:
        arr = np.asarray(frame)
        if arr.dtype != np.uint8:
            arr = arr.astype(np.uint8)
        if arr.shape != (self.height, self.width, 3):
            raise T4FRError(
                f"frame shape {arr.shape} does not match {self.height}x{self.width}x3")
        arr = np.ascontiguousarray(arr)
        payload = arr.tobytes() if self.codec == T4FR_CODEC_RAW else encode_t4fr_rle(arr)
        self._fh.write(_T4FR_RECORD.pack(int(segment), int(stage_frame), len(payload), int(flags)))
        self._fh.write(payload)
        self.frames_written += 1

    # -- lifecycle ---------------------------------------------------------
    def close(self) -> None:
        fh = getattr(self, "_fh", None)
        if fh is not None and not fh.closed:
            fh.flush()
            fh.close()

    def __enter__(self) -> "T4FRWriter":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


# ---------------------------------------------------------------------------
# ZMBV AVI
# ---------------------------------------------------------------------------

_AVIH = struct.Struct("<14I")
_STRH = struct.Struct("<4s4sIHHIIIIIIII4h")  # 60 bytes: 9 DWORDs after the two WORDs
_BITMAPINFOHEADER = struct.Struct("<IiiHHIIiiII")

# ZMBV pixel formats (the low nibble used by DOSBox' encoder).
def _looks_like_zlib(data: bytes) -> bool:
    """True when ``data`` starts with a zlib (deflate) stream header."""
    if len(data) < 2:
        return False
    cmf, flg = data[0], data[1]
    return (cmf & 0x0F) == 8 and ((cmf << 8) | flg) % 31 == 0


_ZMBV_FORMATS = {
    4: ("8bpp-paletted", 1),
    5: ("15bpp-rgb555", 2),
    6: ("16bpp-rgb565", 2),
    7: ("24bpp-bgr", 3),
    8: ("32bpp-bgra", 4),
}


class _AviScanner:
    """Single-pass RIFF walk collecting ``hdrl`` metadata and ``movi`` chunks."""

    def __init__(self, fh, file_size: int):
        self.fh = fh
        self.file_size = file_size
        self.avih = None  # (data_offset, size)
        self.streams: list[dict] = []
        self.movi_chunks: list[tuple[bytes, int, int]] = []
        self.opendml = False
        self.notes: list[str] = []

    # -- entry -------------------------------------------------------------
    def scan(self) -> None:
        position = 0
        size = self.file_size
        while position + 8 <= size:
            self.fh.seek(position)
            header = self.fh.read(8)
            if len(header) < 8 or header[:4] == b"\0\0\0\0":
                break
            chunk_id = header[:4]
            declared = struct.unpack("<I", header[4:8])[0]
            chunk_size = declared
            if chunk_size == 0xFFFFFFFF:
                chunk_size = size - position - 8
            data = position + 8
            end = min(data + chunk_size, size)
            if chunk_id in (b"RIFF", b"LIST") and data + 4 <= size:
                self.fh.seek(data)
                form = self.fh.read(4)
                body = data + 4
                body_end = end
                if chunk_id == b"RIFF":
                    if form not in (b"AVI ", b"AVIX"):
                        self.notes.append(f"top-level RIFF form {form!r} ignored")
                    else:
                        if form == b"AVIX":
                            self.opendml = True
                        if declared == 0 and form == b"AVIX":
                            body_end = size  # some writers leave AVIX size 0
                        self._walk(body, body_end, ())
                else:  # stray top-level LIST: descend rather than abandoning the file
                    self._walk(body, body_end, (form,))
            step = data + chunk_size + (chunk_size & 1)
            if step <= position:
                step = position + 8
            position = step

    # -- recursive chunk walk ---------------------------------------------
    def _walk(self, start: int, end: int, forms: tuple[bytes, ...], depth: int = 0) -> None:
        if depth > 12:
            self.notes.append("LIST nesting deeper than 12 ignored")
            return
        fh = self.fh
        position = start
        while position + 8 <= end:
            fh.seek(position)
            header = fh.read(8)
            if len(header) < 8:
                return
            chunk_id = header[:4]
            declared = struct.unpack("<I", header[4:8])[0]
            chunk_size = declared
            data = position + 8
            if chunk_size == 0xFFFFFFFF or data + chunk_size > end:
                chunk_size = max(0, end - data)
            if chunk_id in (b"LIST", b"RIFF"):
                if chunk_size >= 4:
                    fh.seek(data)
                    form = fh.read(4)
                    body = data + 4
                    body_end = min(data + chunk_size, end)
                    if declared == 0 and form == b"movi":
                        body_end = end  # OpenDML placeholder: movi runs to the LIST end
                    if chunk_id == b"RIFF":
                        self._walk(body, body_end, ())
                    elif form == b"strl":
                        self.streams.append({})
                        self._walk(body, body_end, forms + (b"strl",), depth + 1)
                    elif form == b"hdrl":
                        self._walk(body, body_end, (b"hdrl",), depth + 1)
                    elif form == b"movi" or b"movi" in forms:
                        # 'rec ' sub-lists keep the movi context; nested movi does too.
                        self._walk(body, body_end, forms + ((b"movi",) if form == b"movi" else ()), depth + 1)
                    else:
                        self._walk(body, body_end, forms + (form,), depth + 1)
                position = (data + chunk_size + (chunk_size & 1)
                            if chunk_size else position + 8)
                continue
            self._chunk(chunk_id, data, chunk_size, forms)
            position = data + chunk_size + (chunk_size & 1)

    def _chunk(self, chunk_id: bytes, data: int, size: int, forms: tuple[bytes, ...]) -> None:
        if b"strl" in forms:
            stream = self.streams[-1]
            if chunk_id == b"strh":
                stream["strh"] = (data, size)
            elif chunk_id == b"strf":
                stream["strf"] = (data, size)
            return
        if chunk_id == b"avih" and self.avih is None:
            self.avih = (data, size)
            return
        if b"movi" in forms:
            self.movi_chunks.append((chunk_id, data, size))


class ZmbvAviReader:
    """Decodes a DOSBox ``ZMBV`` AVI into RGB24 frames.

    ``frame(i)`` is stateful: ZMBV delta frames grow out of the preceding
    keyframe (a single persistent zlib stream plus the previous pixel buffer).
    The reader keeps that state across calls and restarts from the nearest
    preceding keyframe when the request jumps backwards; decoded RGB frames are
    cached in a small LRU so jitter comparisons stay cheap.

    Frames are returned as ``(height, width, 3)`` uint8 and must not be mutated.
    """

    def __init__(self, path, *, cache_size: int = 16, palette_scale: str = "auto"):
        self.path = Path(path)
        self.cache_size = max(1, int(cache_size))
        self.palette_scale = palette_scale
        self._fh = open(self.path, "rb")
        try:
            self._read_index()
            self._init_decoder_state()
        except BaseException:
            self._fh.close()
            raise

    # -- index -------------------------------------------------------------
    def _read_index(self) -> None:
        fh = self._fh
        file_size = os.fstat(fh.fileno()).st_size
        scanner = _AviScanner(fh, file_size)
        scanner.scan()
        self.notes = scanner.notes
        self.opendml = scanner.opendml
        if scanner.avih is None:
            raise ZmbvAviError(f"{self.path}: no avih chunk (not an AVI?)")
        avih_offset, avih_size = scanner.avih
        if avih_size < _AVIH.size:
            raise ZmbvAviError(f"{self.path}: avih chunk is {avih_size} bytes")
        fh.seek(avih_offset)
        avih = _AVIH.unpack(fh.read(_AVIH.size))
        self.microsec_per_frame = avih[0]
        self.avih_total_frames = avih[4]
        self.avih_width = avih[8]
        self.avih_height = avih[9]

        if not scanner.streams:
            raise ZmbvAviError(f"{self.path}: no stream headers found")
        # Parse every strh/strf; keep the index because AVI chunk ids use it.
        for index, stream in enumerate(scanner.streams):
            stream["index"] = index
            stream["strh_parsed"] = self._parse_strh(stream.get("strh"))
            stream["strf_parsed"] = self._parse_strf(stream.get("strf"))

        selected = None
        for stream in scanner.streams:
            strh = stream["strh_parsed"]
            strf = stream["strf_parsed"]
            if strh.get("fcc_type") != b"vids":
                continue
            fourcc = strf.get("compression") or strh.get("fcc_handler") or b""
            if fourcc == b"ZMBV":
                selected = stream
                break
            if selected is None:
                selected = stream  # remember one video stream for error reporting
        if selected is None or (selected["strf_parsed"].get("compression") != b"ZMBV"
                                and selected["strh_parsed"].get("fcc_handler") != b"ZMBV"):
            raise ZmbvAviError(
                f"{self.path}: no ZMBV video stream (found "
                f"{[(s['strh_parsed'].get('fcc_type'), s['strf_parsed'].get('compression')) for s in scanner.streams]})"
            )
        self.stream = selected
        self.stream_index = selected["index"]
        strf = selected["strf_parsed"]
        strh = selected["strh_parsed"]

        self.width = int(strf.get("width") or self.avih_width)
        raw_height = int(strf.get("height") or self.avih_height)
        self.dib_height = raw_height
        self.top_down = raw_height < 0
        self.height = abs(raw_height)
        if self.width <= 0 or self.height <= 0:
            raise ZmbvAviError(f"{self.path}: invalid frame size {self.width}x{self.height}")

        rate = int(strh.get("rate") or 0)
        scale = int(strh.get("scale") or 0)
        if rate > 0 and scale > 0:
            self.fps = rate / float(scale)
        elif self.microsec_per_frame:
            self.fps = 1_000_000.0 / float(self.microsec_per_frame)
        elif self.avih_total_frames > 1:
            self.fps = 30.0
            self.notes.append("no fps metadata; assuming 30 fps")
        else:
            self.fps = 30.0
            self.notes.append("no fps metadata; assuming 30 fps")
        self.rate = rate
        self.scale = scale
        self.declared_length = int(strh.get("length") or 0)
        self.strf_palette = strf.get("palette")

        prefix = f"{self.stream_index:02d}".encode("ascii")
        frames: list[tuple[int, int]] = []
        for chunk_id, data, size in scanner.movi_chunks:
            if chunk_id[:2] == prefix and chunk_id[2:] in (b"dc", b"db"):
                frames.append((data, size))
        self._frames = frames
        self.frame_count = len(frames)
        if self.frame_count == 0:
            raise ZmbvAviError(f"{self.path}: movi contains no video chunks for stream {self.stream_index}")
        if self.avih_total_frames and self.avih_total_frames != self.frame_count:
            self.notes.append(
                f"avih total_frames={self.avih_total_frames} but movi has {self.frame_count} chunks")

        # One byte read per frame: the keyframe flag drives the seek strategy.
        self._keyframes: list[int] = []
        for index, (offset, size) in enumerate(self._frames):
            if size:
                fh.seek(offset)
                if fh.read(1)[0] & 0x01:
                    self._keyframes.append(index)
        if not self._keyframes:
            self.notes.append("no keyframe flags found; every decode will fail before the first key")

    def _parse_strh(self, location):
        if not location or location[1] < _STRH.size:
            return {}
        self._fh.seek(location[0])
        values = _STRH.unpack(self._fh.read(_STRH.size))
        return {
            "fcc_type": values[0],
            "fcc_handler": values[1],
            "flags": values[2],
            "initial_frames": values[5],
            "scale": values[6],
            "rate": values[7],
            "start": values[8],
            "length": values[9],
            "suggested_buffer": values[10],
        }

    def _parse_strf(self, location):
        if not location or location[1] < _BITMAPINFOHEADER.size:
            return {}
        self._fh.seek(location[0])
        raw = self._fh.read(location[1])
        (size, width, height, planes, bit_count, compression,
         image_size, _xppm, _yppm, _used, _important) = _BITMAPINFOHEADER.unpack(raw[:_BITMAPINFOHEADER.size])
        palette = None
        if bit_count == 8 and len(raw) >= 40 + 1024:
            palette = np.frombuffer(raw[40:40 + 1024], dtype=np.uint8).reshape(256, 4)[:, :3].copy()
        return {
            "size": size, "width": width, "height": height, "planes": planes,
            "bit_count": bit_count, "compression": compression,
            "image_size": image_size, "palette": palette,
        }

    # -- decoder state -----------------------------------------------------
    def _init_decoder_state(self) -> None:
        self._decode_pos = -1  # index of the last decoded frame
        self._prev_rgb: Optional[np.ndarray] = None
        self._prev_raw: Optional[np.ndarray] = None
        self._palette: Optional[np.ndarray] = None
        self._palette_mode = self.palette_scale
        self._zobj: Optional[zlib.Decompress] = None
        self._compressed = None
        self._fmt = None
        self._block_w = 0
        self._block_h = 0
        self._grids = None
        self.decode_warnings: list[str] = []
        self.last_keyframe_info: dict = {}
        self._cache: "collections.OrderedDict[int, np.ndarray]" = collections.OrderedDict()

    def _reset_to(self, keyframe: int) -> None:
        self._decode_pos = keyframe - 1
        self._prev_rgb = None
        self._prev_raw = None
        self._palette = None
        self._palette_mode = self.palette_scale
        self._zobj = None
        self._compressed = None
        self._grids = None

    def _chunk(self, index: int) -> bytes:
        offset, size = self._frames[index]
        self._fh.seek(offset)
        return self._fh.read(size)

    def _remember(self, index: int, frame: np.ndarray) -> None:
        self._cache[index] = frame
        self._cache.move_to_end(index)
        while len(self._cache) > self.cache_size:
            self._cache.popitem(last=False)

    def frame(self, index: int) -> np.ndarray:
        """Decode and return frame ``index`` (0-based in movi order)."""
        index = int(index)
        if index < 0:
            index += self.frame_count
        if not 0 <= index < self.frame_count:
            raise IndexError(f"frame index {index} outside 0..{self.frame_count - 1}")
        cached = self._cache.get(index)
        if cached is not None:
            self._cache.move_to_end(index)
            return cached

        if self._keyframes:
            kf_index = bisect.bisect_right(self._keyframes, index) - 1
            keyframe = self._keyframes[kf_index] if kf_index >= 0 else 0
        else:
            keyframe = 0
        if (self._decode_pos < keyframe - 1 or index <= self._decode_pos
                or index - self._decode_pos > 256):
            self._reset_to(keyframe)
        for i in range(self._decode_pos + 1, index + 1):
            rgb = self._decode_frame(i)
            self._decode_pos = i
            self._remember(i, rgb)
        return self._cache[index]

    def __getitem__(self, index: int) -> np.ndarray:
        return self.frame(index)

    def __len__(self) -> int:
        return self.frame_count

    def iter_frames(self) -> Iterator[tuple[int, np.ndarray]]:
        for index in range(self.frame_count):
            yield index, self.frame(index)

    # -- frame decode ------------------------------------------------------
    def _decode_frame(self, index: int) -> np.ndarray:
        data = self._chunk(index)
        if not data:
            # Empty video chunk: the encoder dropped a frame that is identical
            # to the previous one.  Repeat both the RGB and the codec buffer.
            if self._prev_rgb is None:
                return np.zeros((self.height, self.width, 3), dtype=np.uint8)
            return self._prev_rgb
        flags = data[0]
        if flags & 0x01:
            return self._decode_keyframe(data)
        return self._decode_delta(data, flags)

    def _decode_payload(self, payload: bytes) -> bytes:
        if not self._compressed:
            return payload
        if self._zobj is None:
            raise ZmbvAviError(f"{self.path}: delta frame before any compressed keyframe")
        try:
            return self._zobj.decompress(payload)
        except zlib.error as error:
            raise ZmbvAviError(f"{self.path}: zlib error in ZMBV stream: {error}") from error

    def _decode_keyframe(self, data: bytes) -> np.ndarray:
        if len(data) < 7:
            raise ZmbvAviError(f"{self.path}: truncated ZMBV keyframe header")
        hi_ver, lo_ver, comp, fmt, block_w, block_h = data[1:7]
        if hi_ver != 0 or lo_ver not in (0, 1):
            raise ZmbvAviError(f"{self.path}: unsupported ZMBV version {hi_ver}.{lo_ver}")
        if fmt not in _ZMBV_FORMATS:
            raise ZmbvAviError(f"{self.path}: unsupported ZMBV pixel format {fmt}")
        if block_w == 0 or block_h == 0:
            raise ZmbvAviError(f"{self.path}: invalid ZMBV block size {block_w}x{block_h}")
        self._compressed = bool(comp)
        self._fmt = fmt
        self._block_w = block_w
        self._block_h = block_h
        self._grids = None
        if comp:
            payload = data[7:]
            self._zobj = zlib.decompressobj()
            stream = None
            if not (fmt == 4 and len(payload) >= 768 and not _looks_like_zlib(payload)):
                try:
                    stream = self._zobj.decompress(payload)
                except zlib.error:
                    stream = None
            if not stream and fmt == 4 and len(payload) >= 768:
                # Tolerate recordings that keep the 768-byte palette ahead of
                # the zlib stream instead of compressing it with the pixels.
                # The interpreter below accepts "palette + indices" either way.
                palette_prefix = bytes(payload[:768])
                self._zobj = zlib.decompressobj()
                try:
                    stream = palette_prefix + self._zobj.decompress(payload[768:])
                    if len(self.decode_warnings) < 8:
                        self.decode_warnings.append(
                            "8bpp keyframe stored its palette ahead of the zlib stream")
                except zlib.error as error:
                    raise ZmbvAviError(
                        f"{self.path}: zlib error in ZMBV keyframe: {error}") from error
            elif not stream:
                raise ZmbvAviError(f"{self.path}: zlib error in ZMBV keyframe")
        else:
            self._zobj = None
            stream = data[7:]
        name, bytes_per_pixel = _ZMBV_FORMATS[fmt]
        self.last_keyframe_info = {
            "pixel_format": name, "zmbv_format": fmt, "compression": "zlib" if comp else "raw",
            "block": [block_w, block_h],
        }
        pixels = self.width * self.height
        if fmt == 4:
            if len(stream) >= pixels + 768:
                palette = np.frombuffer(stream[:768], dtype=np.uint8).reshape(256, 3)
                indices = stream[768:768 + pixels]
            elif len(stream) >= pixels and self.strf_palette is not None:
                palette = self.strf_palette
                indices = stream[:pixels]
            else:
                raise ZmbvAviError(
                    f"{self.path}: 8bpp keyframe carries {len(stream)} bytes; "
                    f"expected palette+{pixels} or a strf palette"
                )
            self._palette = self._prepare_palette(palette)
            raw = np.frombuffer(indices, dtype=np.uint8).reshape(self.height, self.width).copy()
            # Raw buffers always stay in codec order: delta motion vectors and
            # XOR data address codec rows, so any DIB flip happens at RGB time.
            self._prev_raw = raw
            rgb = self._convert(raw)
        else:
            needed = pixels * bytes_per_pixel
            if len(stream) < needed:
                raise ZmbvAviError(
                    f"{self.path}: {name} keyframe carries {len(stream)} bytes, need {needed}")
            raw = np.frombuffer(stream[:needed], dtype=np.uint8).reshape(
                self.height, self.width, bytes_per_pixel).copy()
            self._prev_raw = raw
            rgb = self._convert(raw)
        self._prev_rgb = rgb
        return rgb

    def _prepare_palette(self, palette: np.ndarray) -> np.ndarray:
        table = np.ascontiguousarray(np.asarray(palette, dtype=np.uint8).reshape(256, 3))
        if self._palette_mode == "auto":
            # DOSBox-X writes 8-bit DAC values; some capture paths emit the
            # native 6-bit VGA range.  Only a whole-table 6-bit range is rescaled.
            self._palette_mode = "6bit" if int(table.max()) <= 63 else "8bit"
        if self._palette_mode == "6bit":
            table = ((table.astype(np.uint16) << 2) | (table.astype(np.uint16) >> 4)).astype(np.uint8)
        return table

    def _ensure_grids(self):
        if self._grids is not None:
            return self._grids
        height, width = self.height, self.width
        block_w, block_h = self._block_w, self._block_h
        blocks_x = (width + block_w - 1) // block_w
        blocks_y = (height + block_h - 1) // block_h
        dest_y = ((np.arange(blocks_y, dtype=np.int32) * block_h)[:, None, None, None]
                  + np.arange(block_h, dtype=np.int32)[None, None, :, None])
        dest_x = ((np.arange(blocks_x, dtype=np.int32) * block_w)[None, :, None, None]
                  + np.arange(block_w, dtype=np.int32)[None, None, None, :])
        inside = (dest_y < height) & (dest_x < width)
        self._grids = {
            "blocks_x": blocks_x, "blocks_y": blocks_y,
            "dest_y": dest_y, "dest_x": dest_x, "inside": inside,
        }
        return self._grids

    def _decode_delta(self, data: bytes, flags: int) -> np.ndarray:
        if self._prev_raw is None or self._prev_rgb is None:
            raise ZmbvAviError(f"{self.path}: ZMBV delta frame without a preceding keyframe")
        fmt = self._fmt
        name, bytes_per_pixel = _ZMBV_FORMATS[fmt]
        stream = self._decode_payload(data[1:])
        offset = 0
        if flags & 0x02:  # ZMBV_DELTAPAL: palette change travels with this delta
            if fmt != 4:
                raise ZmbvAviError(f"{self.path}: delta palette on {name} stream")
            if len(stream) < 768:
                raise ZmbvAviError(f"{self.path}: truncated delta palette")
            self._palette = self._prepare_palette(
                np.frombuffer(stream[:768], dtype=np.uint8).reshape(256, 3))
            offset = 768

        grids = self._ensure_grids()
        blocks_x, blocks_y = grids["blocks_x"], grids["blocks_y"]
        block_w, block_h = self._block_w, self._block_h
        mv_count = blocks_x * blocks_y
        mv_bytes = (mv_count * 2 + 3) & ~3
        if len(stream) < offset + mv_bytes:
            raise ZmbvAviError(
                f"{self.path}: delta stream {len(stream)} bytes, need {offset + mv_bytes} for "
                f"{blocks_x}x{blocks_y} motion vectors")
        motion = np.frombuffer(stream, dtype=np.uint8, count=mv_count * 2,
                               offset=offset).reshape(blocks_y, blocks_x, 2)
        offset += mv_bytes

        raw_dx = motion[:, :, 0].astype(np.int16)
        raw_dy = motion[:, :, 1].astype(np.int16)
        has_xor = (raw_dx & 1).astype(bool)
        dx = np.where(raw_dx >= 128, raw_dx - 256, raw_dx) >> 1
        dy = np.where(raw_dy >= 128, raw_dy - 256, raw_dy) >> 1

        prev = self._prev_raw
        height, width = self.height, self.width
        if not has_xor.any() and not dx.any() and not dy.any():
            current = prev
        else:
            src_y = grids["dest_y"] + dy[:, :, None, None]
            src_x = grids["dest_x"] + dx[:, :, None, None]
            valid = (grids["inside"]
                     & (src_y >= 0) & (src_y < height)
                     & (src_x >= 0) & (src_x < width))
            gathered = prev[np.clip(src_y, 0, height - 1), np.clip(src_x, 0, width - 1)]
            if fmt == 4:
                current = gathered * valid  # out-of-bounds copies become 0
                current = np.ascontiguousarray(current.transpose(0, 2, 1, 3))
            else:
                current = gathered * valid[..., None]
                current = np.ascontiguousarray(current.transpose(0, 2, 1, 3, 4))
            current = current.reshape(
                blocks_y * block_h, blocks_x * block_w, -1)[:height, :width]
            if fmt == 4:
                current = current[:, :, 0]

        if has_xor.any():
            edge_heights = np.minimum(block_h, height - np.arange(blocks_y) * block_h)
            edge_widths = np.minimum(block_w, width - np.arange(blocks_x) * block_w)
            sizes = (edge_heights[:, None] * edge_widths[None, :] * bytes_per_pixel) * has_xor
            needed = int(sizes.sum())
            if len(stream) - offset < needed:
                raise ZmbvAviError(
                    f"{self.path}: delta XOR stream {len(stream) - offset} bytes, need {needed}")
            for byi, bxi in np.argwhere(has_xor):
                block_rows = int(edge_heights[byi])
                block_cols = int(edge_widths[bxi])
                nbytes = block_rows * block_cols * bytes_per_pixel
                shape = (block_rows, block_cols) if fmt == 4 else (
                    block_rows, block_cols, bytes_per_pixel)
                block = np.frombuffer(stream, dtype=np.uint8, count=nbytes,
                                      offset=offset).reshape(shape)
                y0 = int(byi) * block_h
                x0 = int(bxi) * block_w
                current[y0:y0 + block_rows, x0:x0 + block_cols] ^= block
                offset += nbytes
            if len(stream) - offset > 0 and len(self.decode_warnings) < 8:
                self.decode_warnings.append(
                    f"delta frame had {len(stream) - offset} trailing bytes")

        self._prev_raw = current
        rgb = self._convert(current)
        self._prev_rgb = rgb
        return rgb

    def _convert(self, raw: np.ndarray) -> np.ndarray:
        fmt = self._fmt
        if fmt == 4:
            out = np.ascontiguousarray(self._palette[raw])
            return np.ascontiguousarray(out[::-1]) if self._flip else out
        contiguous = np.ascontiguousarray(raw)
        height, width = self.height, self.width
        if fmt in (5, 6):
            values = contiguous.view("<u2").reshape(height, width)
            if fmt == 5:
                red = ((values >> 10) & 31).astype(np.uint8)
                green = ((values >> 5) & 31).astype(np.uint8)
                blue = (values & 31).astype(np.uint8)
                red = (red << 3) | (red >> 2)
                green = (green << 3) | (green >> 2)
                blue = (blue << 3) | (blue >> 2)
            else:
                red = ((values >> 11) & 31).astype(np.uint8)
                green = ((values >> 5) & 63).astype(np.uint8)
                blue = (values & 31).astype(np.uint8)
                red = (red << 3) | (red >> 2)
                green = (green << 2) | (green >> 4)
                blue = (blue << 3) | (blue >> 2)
            out = np.empty((height, width, 3), dtype=np.uint8)
            out[:, :, 0] = red
            out[:, :, 1] = green
            out[:, :, 2] = blue
            return out
        if fmt == 7:
            out = np.ascontiguousarray(contiguous[:, :, ::-1])
        else:
            # fmt == 8: bytes are B, G, R, X -> RGB
            out = np.ascontiguousarray(contiguous[:, :, [2, 1, 0]])
        return np.ascontiguousarray(out[::-1]) if self._flip else out

    @property
    def _flip(self) -> bool:
        # DOSBox/DOSBox-X ZMBV always encodes scanlines top-down even when
        # BITMAPINFOHEADER.biHeight is positive (matches FFmpeg libavcodec/zmbv.c).
        return False

    # -- lifecycle ---------------------------------------------------------
    def close(self) -> None:
        fh = getattr(self, "_fh", None)
        if fh is not None and not fh.closed:
            fh.close()

    def __enter__(self) -> "ZmbvAviReader":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def info(self) -> dict:
        return {
            "path": str(self.path),
            "fourcc": "ZMBV",
            "width": self.width,
            "height": self.height,
            "dib_height": self.dib_height,
            "top_down": self.top_down,
            "fps": self.fps,
            "rate": self.rate,
            "scale": self.scale,
            "microsec_per_frame": self.microsec_per_frame,
            "frame_count": self.frame_count,
            "avih_total_frames": self.avih_total_frames,
            "keyframes": len(self._keyframes),
            "stream_index": self.stream_index,
            "opendml": self.opendml,
            "codec": (self.last_keyframe_info or {}).get("pixel_format"),
            "block": (self.last_keyframe_info or {}).get("block"),
            "notes": list(self.notes) + list(self.decode_warnings),
        }
