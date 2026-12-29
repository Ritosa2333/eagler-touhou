"""Synthetic ECL records for isolated th12 original-CPU probes."""
import struct


def word(value):
    return struct.pack('<i', value)


def floating(value):
    return struct.pack('<f', value)


def string(value):
    raw = value.encode('ascii') + b'\0'
    raw += bytes(-len(raw) & 3)
    return word(len(raw)) + raw


def unpadded_string(value):
    raw = value.encode('ascii') + b'\0'
    return word(len(raw)) + raw + bytes(-len(raw) & 3)


def ins(op, args=(), time=0, mask=0):
    payload = b''.join(args)
    return struct.pack('<iHHHBBI', time, op, 16 + len(payload), mask, 63, len(args), 0) + payload


def scpt(bodies):
    names = b''.join(name.encode('ascii') + b'\0' for name, _ in bodies)
    names_at = 36 + 4 * len(bodies)
    raw = bytearray((names_at + len(names) + 3) & ~3)
    raw[:4] = b'SCPT'
    struct.pack_into('<H', raw, 4, 1)
    struct.pack_into('<H', raw, 16, len(bodies))
    raw[names_at:names_at + len(names)] = names
    entries = {}
    for index, (name, code) in enumerate(bodies):
        struct.pack_into('<I', raw, 36 + 4 * index, len(raw))
        entries[name] = (names_at, len(raw))
        names_at += len(name) + 1
        raw += b'ECLH' + bytes(12) + b''.join(code)
    return bytes(raw), entries


def single_routine(name, code):
    data, entries = scpt([(name, code)])
    return data, entries[name][1]
