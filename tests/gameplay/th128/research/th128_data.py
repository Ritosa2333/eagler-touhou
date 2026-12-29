from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'ports/th128/tools'))
from th128_assets.ice_masks import EXE_SHA256
from th128_assets.pipeline import PROJECT as ROOT


def generation(variant):
    local = ROOT / 'local'
    catalog = json.loads((local / 'catalog.json').read_text(encoding='utf-8'))
    manifest = (local / catalog['variants'][variant]['manifest']).resolve()
    if not manifest.is_relative_to(local.resolve()):
        raise ValueError('Prepared manifest outside local assets')
    return manifest.parent


def report_path(path, prefix):
    destination = Path(path).resolve()
    allowed = ROOT / 'local/research'
    if (allowed.resolve() != allowed or destination.parent != allowed
            or destination.suffix != '.json' or not destination.name.startswith(prefix)
            or destination.drive.lower() == 'e:'):
        raise ValueError(f'Report must be local/research/{prefix}*.json')
    return destination
