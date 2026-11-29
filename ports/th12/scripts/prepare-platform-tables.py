"""Prepare the SDL platform tables for a Runtime release, never execute the EXE."""
import argparse
import hashlib
import pathlib
import struct
import pefile
from retail_version import validate_executable

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--exe', required=True, type=pathlib.Path)
parser.add_argument('--output', required=True, type=pathlib.Path)
args = parser.parse_args()
validate_executable(args.exe)
pe = pefile.PE(str(args.exe))
base = pe.OPTIONAL_HEADER.ImageBase
parts = [b'TH12META', struct.pack('<I', 1), pe.get_data(0x4a3e14 - base, 8), struct.pack('<I', 31)]
for index in range(31):
    row = pe.get_data(0x4af280 - base + index * 0xd0, 0xd0)
    parts.append(row[:196] + row[196:204])
parts.append(struct.pack('<I', 60))
sounds = []
for index in range(60):
    row = pe.get_data(0x4ae5a0 - base + index * 20, 20)
    sound_id, name_index = struct.unpack_from('<II', row)
    pointer = struct.unpack('<I', pe.get_data(0x4aea50 - base + name_index * 4, 4))[0]
    name = pe.get_string_at_rva(pointer - base)
    if not name.startswith(b'se_') or not name.endswith(b'.wav') or len(name) > 200:
        raise ValueError('Unsupported sound filename')
    volume = struct.unpack_from('<h', row, 8)[0]
    loop = bool(struct.unpack_from('<I', row, 12)[0])
    sounds.append((sound_id, struct.pack('<iiiI', sound_id, volume, loop, len(name)) + name))
parts.extend(row for _, row in sorted(sounds))
parts.append(struct.pack('<I', 8))
for index in range(8):
    pointer = struct.unpack('<I', pe.get_data(0x4b33c0 - base + index * 4, 4))[0]
    line = pe.get_string_at_rva(pointer - base).decode('cp932').encode('utf-8')
    parts.extend([struct.pack('<I', len(line)), line])
data = b''.join(parts)
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_bytes(data)
print(f'{len(data)} bytes | sha256 {hashlib.sha256(data).hexdigest()}')
