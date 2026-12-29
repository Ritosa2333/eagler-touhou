"""Prepare the local tables used by the browser and native stage loader."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import struct

from th128_assets.bullet_profiles import read_boss_bullet_profiles, read_bullet_profiles, read_profile
from th128_assets.formats import require
from th128_assets.ice_masks import EXE_SHA256, read_ice_masks
from th128_assets.pipeline import PROJECT, atomic_json


def read_sound_bindings(binary):
    import pefile

    image = pefile.PE(data=binary)
    try:
        base = image.OPTIONAL_HEADER.ImageBase
        require(base == 0x400000, 'unexpected original image base')
        table = image.get_data(0x4b1268 - base, 76 * 20)
        require(len(table) == 76 * 20, 'truncated native sound table')
        sounds = {}
        for row, (identifier, wave, volume, loop, _) in enumerate(struct.iter_unpack('<IIh2xII', table)):
            require(identifier < 76 and wave <= 64 and str(identifier) not in sounds,
                    'unexpected native sound table')
            pointer = struct.unpack('<I', image.get_data(0x4b1858 - base + wave * 4, 4))[0]
            name = image.get_data(pointer - base, 64).split(b'\0', 1)[0].decode('ascii')
            require(re.fullmatch(r'se_[A-Za-z0-9_-]+\.wav', name), 'invalid native sound asset name')
            sounds[str(identifier)] = {'name': name, 'volumeRaw': volume, 'sourceRow': row,
                                       'waveIndex': wave, 'loop': bool(loop)}
        return {'exeSha256': EXE_SHA256, 'schema': 'th128-prepared-sound-bindings/1',
                'sounds': sounds, 'sourceTableAddress': '0x004b1268'}
    finally:
        image.close()


def read_spell_profiles(binary):
    profiles = []
    for bullet, script in ((23, 77), (29, 282)):
        data = read_profile(binary, 0x4b24d0 + bullet * 288, script)
        profiles.append({'type': bullet, 'hex': data.hex(), 'sha256': hashlib.sha256(data).hexdigest()})
    return {'schema': 'th128-original-spell-bullet-profiles/1',
            'sourceExeSha256': EXE_SHA256, 'profiles': profiles}


GROUPS = {
    'native': ('bullet-native-profiles.json', read_bullet_profiles),
    'boss': ('bullet-boss-profiles.json', read_boss_bullet_profiles),
    'spell': ('bullet-spell-profiles.json', read_spell_profiles),
    'ice': ('ice-masks.json', read_ice_masks),
}
SCRIPTS = {'8': 43, '18': 72, '20': 74}


def prepare(executable, profile):
    local = PROJECT / 'local'
    with Path(executable).open('rb') as source:
        binary = source.read(1048577)
    require(hashlib.sha256(binary).hexdigest() == EXE_SHA256, 'expected Japanese TH128 1.00a')
    require(local.resolve() == local.absolute(), 'local assets must not be redirected')
    if profile in GROUPS:
        name, read = GROUPS[profile]
        report = read(binary)
        catalog = json.loads((local / 'catalog.json').read_text(encoding='utf-8'))
        require(catalog['variants'], 'no prepared variants')
        for variant in catalog['variants'].values():
            output = (local / variant['manifest']).parent / 'animations' / name
            require(output.resolve().is_relative_to(local.resolve()) and not output.is_symlink(),
                    'invalid prepared asset destination')
            atomic_json(output, report)
        return report

    directory = local / 'runtime'
    require(directory.resolve() == directory.absolute() and directory.drive.lower() != 'e:',
            'runtime tables must stay inside local assets')
    directory.mkdir(parents=True, exist_ok=True)
    if profile in ('sound', '8'):
        bindings = read_sound_bindings(binary)
        destination = directory / 'sound-bindings.json'
        require(not destination.is_symlink(), 'sound bindings must not be redirected')
        atomic_json(destination, bindings)
        if profile == 'sound':
            return bindings

    address = 0x4b24d0 + 288 * int(profile)
    data = read_profile(binary, address, SCRIPTS[profile])
    report = {'schema': 'th128-original-bullet-profile/1', 'type': int(profile), 'bytes': len(data),
              'sourceAddress': f'0x{address:08x}', 'sha256': hashlib.sha256(data).hexdigest(),
              'exeSha256': EXE_SHA256, 'rawOriginalTable': True}
    destination = directory / f'bullet-profile-{profile}.bin'
    require(not destination.is_symlink() and not destination.with_suffix('.json').is_symlink(),
            'runtime profile output must not be redirected')
    destination.write_bytes(data)
    atomic_json(destination.with_suffix('.json'), report)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--exe', type=Path, required=True)
    parser.add_argument('--profile', choices=['sound', *SCRIPTS, *GROUPS], default='sound')
    arguments = parser.parse_args()
    prepare(arguments.exe, arguments.profile)
    print(f'Prepared TH128 {arguments.profile} tables')
