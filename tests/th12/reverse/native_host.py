"""Create a fresh provider namespace for every independent original-CPU case."""
from importlib.util import module_from_spec, spec_from_file_location

from probe_paths import HERE

PROVIDER = HERE / 'native-enemy-provider.py'


def load_host(path, *, managers=False):
    # The callbacks read this live namespace when the sampler advances a frame.
    spec = spec_from_file_location(path.stem, path)
    host = module_from_spec(spec)
    host.initialize_managers = managers
    spec.loader.exec_module(host)
    return vars(host)
