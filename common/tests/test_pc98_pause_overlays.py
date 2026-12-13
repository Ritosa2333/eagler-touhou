"""Check the shipped JP/CN hook bytes without redistributing game disks."""
import json
from pathlib import Path
import runpy

ports = Path(__file__).resolve().parents[2] / 'ports'
for title in ('th04',):
    port = ports / title
    patch = runpy.run_path(str(port / 'tools/build_pause_overlay.py'))['patch']
    entries = json.loads((port / 'web/netplay/native-pause-overlay.json').read_text())['languages']
    for language in ('jp', 'cn'):
        expected = dict(entries[language])
        del expected['sourceMainSha256']
        image = bytearray(0x20000)
        before = bytes.fromhex(expected['before'])
        name = 'patch-jp.json' if language == 'jp' else 'patch.json'
        manifest = json.loads((port / 'web' / name).read_text())
        offset = expected['replace']
        image[offset:offset+len(before)] = before
        actual = patch(manifest, image, expected.get('removeRelocations', []))
        assert actual == expected, (title, language, [key for key in expected if actual.get(key) != expected[key]])
        print(title, language, len(before), len(bytes.fromhex(actual['code'])), 'verified')
