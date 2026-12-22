#!/usr/bin/env python3
"""Build authority metadata and publish incrementally verified node inventories."""
import concurrent.futures
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import tempfile
import threading
import time
import urllib.parse
from types import SimpleNamespace
import requests

SESSIONS = threading.local()
SCHEMA = 'eagler-touhou/resource-publication/1'


def read(path):
    return json.loads(Path(path).read_text())


def identity(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def atomic(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = (json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    if path.exists() and path.read_bytes() == data:
        return
    fd, temporary = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def resource_path(value):
    path = '/' + value.lstrip('/')
    decoded = urllib.parse.unquote(path)
    if (not (path.startswith(('/games/', '/shared/', '/language/', '/language-updates/'))
             or re.fullmatch(r'/runtime/(?:[A-Za-z0-9_-]+/)+[a-f0-9]{64}/fonts/[A-Za-z0-9._-]+', path))
            or re.search(r'[?#\\\s\x00-\x1f]', decoded)
            or any(part in ('.', '..') for part in decoded.split('/')) or '%' in decoded):
        raise ValueError('Invalid resource path: ' + value)
    return path


def validate_catalog(catalog):
    if catalog.get('schema') != SCHEMA or catalog.get('catalogId') != identity(catalog['files']):
        raise ValueError('Invalid authoritative resource catalog')
    for path, entry in catalog['files'].items():
        if resource_path(path) != path or not re.fullmatch('[0-9a-f]{64}', entry['sha256']):
            raise ValueError('Invalid resource identity: ' + path)
        if type(entry['bytes']) is not int or entry['bytes'] <= 0 or type(entry['original']) is not bool:
            raise ValueError('Invalid resource size or policy: ' + path)
    return catalog


def catalog_source(config):
    source = Path(config['source']).resolve(strict=True)
    metadata = {}

    def document(relative):
        data = (source / relative).read_bytes()
        metadata[relative] = data
        return json.loads(data)

    release = document('release-manifest.json')
    manifest = document('site-manifest.json')
    files = {}

    def add(relative, entry, original):
        if re.fullmatch(r'assets/fonts/[A-Za-z0-9._-]+\.(ttc|ttf|otf)', relative):
            return
        path = resource_path(relative)
        value = {key: entry[key] for key in ('bytes', 'sha256')}
        value['original'] = original
        if path in files and files[path] != value:
            raise ValueError('Conflicting resource: ' + path)
        files[path] = value

    def declaration(entry, original, directory=''):
        for item in entry.get('parts') or [entry]:
            add(str(PurePosixPath(directory) / item['source'].lstrip('/')), item, original)

    for game in manifest['games'].values():
        if package := game.get('package'):
            relative = PurePosixPath(package['descriptor'])
            if relative.is_absolute() or '..' in relative.parts:
                raise ValueError('Invalid package path')
            descriptor = document(str(relative))
            requirement = descriptor.get('runtimeRequirement', {})
            original = {requirement.get('dataFile'), *requirement.get('dataFiles', [])}
            for component in descriptor['components'].values():
                kind = component['type']
                if (kind.startswith('pc98-') or kind in ('music', 'ogg', 'midi', 'wav')
                        or kind == 'resource' and requirement.get('th075Resources') == 1):
                    original.update(component.get('files', []))
                    original.update(entry['file'] for entry in component.get('entries', []))
            for key, entry in descriptor['files'].items():
                declaration(entry, key in original)
        for language in game.get('languages', []):
            if pack := language.get('pack'):
                add(pack['url'], pack, False)
        if packs := game.get('th128LanguagePacks'):
            for relative in dict.fromkeys([*packs.get('normal', {}).values(), packs.get('multiplayer')]):
                if not relative:
                    continue
                path = resource_path(relative).lstrip('/')
                if not (source / path).is_file() and config.get('th128LanguageInventory'):
                    published = read(config['th128LanguageInventory'])
                    directory = '/' + str(PurePosixPath(path).parent) + '/objects/'
                    matching = {key: entry for key, entry in published.items()
                                if key == '/' + path or key.startswith(directory)}
                    if '/' + path not in matching or len(matching) < 2:
                        raise ValueError('Incomplete language inventory: ' + path)
                    for key, entry in matching.items():
                        add(key.lstrip('/'), entry, False)
                    continue
                pack = document(path)
                if (pack.get('schema') != 'eagler-touhou/th128-language/1' or pack.get('game') != 'th128'
                        or pack.get('revision') != PurePosixPath(path).parent.name):
                    raise ValueError('Invalid language package: ' + path)
                add(path, dict(bytes=len(metadata[path]), sha256=hashlib.sha256(metadata[path]).hexdigest()), False)
                declaration(pack['file'], False, str(PurePosixPath(path).parent))
    for entry in document('deployment.json')['files']:
        if entry['path'].startswith('runtime/') and '/fonts/' in entry['path']:
            add(entry['path'], entry, False)
    result = dict(schema=SCHEMA, releaseId=release['releaseId'], files=files, catalogId=identity(files))
    validate_catalog(result)
    if source != Path(config['source']).resolve() or any((source / p).read_bytes() != data for p, data in metadata.items()):
        raise RuntimeError('Authority changed during catalog preparation')
    return result


def catalog(config):
    result = catalog_source(config)
    sources = config.get('additionalSources', [])
    if not isinstance(sources, list) or len(sources) > 3:
        raise ValueError('Invalid additional active resource sources')
    for source in sources:
        extra = catalog_source({**config, 'source': source})
        for path, entry in extra['files'].items():
            if path in result['files'] and result['files'][path] != entry:
                raise ValueError('Conflicting active resource: ' + path)
            result['files'][path] = entry
    result['catalogId'] = identity(result['files'])
    validate_catalog(result)
    atomic(config['output'], result)
    for output in config.get('exports', []):
        atomic(output, result)
    return {'catalogId': result['catalogId'], 'resources': len(result['files'])}


@contextmanager
def request(url, origin, method='GET', headers=None):
    if not hasattr(SESSIONS, 'http'):
        SESSIONS.http = requests.Session()
        SESSIONS.http.trust_env = False
    fields = {'Origin': origin, 'User-Agent': 'curl/8.14.1', 'Accept-Encoding': 'identity'}
    fields.update(headers or {})
    with SESSIONS.http.request(method, url, headers=fields, stream=True, timeout=(5, 12)) as response:
        try:
            yield SimpleNamespace(status=response.status_code, headers=response.headers, read=response.raw.read)
        finally:
            if method in ('HEAD', 'OPTIONS') or response.status_code >= 400:
                response.raw.read(4096)


def cors(response, origin):
    if response.headers.get('Access-Control-Allow-Origin') not in ('*', origin):
        raise ValueError('Missing CORS origin')
    if response.headers.get('Access-Control-Allow-Origin') == origin:
        if 'origin' not in tokens(response, 'Vary'):
            raise ValueError('Missing Vary: Origin')
    if response.headers.get('Cross-Origin-Resource-Policy') != 'cross-origin':
        raise ValueError('Missing cross-origin resource policy')


def tokens(response, header):
    return {part.strip().lower() for part in response.headers.get(header, '').split(',')}


def scheduled_checks(proofs, paths, config):
    limit = config.get('httpChecksPerRun', 2)
    if type(limit) is not int or not 1 <= limit <= 16:
        raise ValueError('httpChecksPerRun must be between 1 and 16')
    return set(sorted((path for path in paths if path in proofs),
                      key=lambda path: (proofs[path].get('checkedAt', 0), path))[:limit])


def check_http(base, path, entry, origins):
    for origin in origins:
        url = base.rstrip('/') + path + '?resource-contract=' + entry['sha256'][:16]
        with request(url, origin, headers={'Range': 'bytes=0-0'}) as response:
            cors(response, origin)
            if (response.status != 206 or response.headers.get('Content-Range') != f"bytes 0-0/{entry['bytes']}"
                    or response.read(2) != entry['firstByte']):
                raise ValueError('Invalid Range response or content')
            if response.headers.get('Content-Length') != '1':
                raise ValueError('Invalid partial Content-Length')
            if not {'content-length', 'content-range', 'accept-ranges', 'etag'} <= tokens(response, 'Access-Control-Expose-Headers'):
                raise ValueError('Missing exposed response headers')
        with request(url, origin, 'HEAD') as response:
            cors(response, origin)
            if response.status != 200 or response.headers.get('Content-Length') != str(entry['bytes']):
                raise ValueError('Invalid HEAD length')
            if response.headers.get('Accept-Ranges') != 'bytes' or not response.headers.get('ETag'):
                raise ValueError('Missing byte ranges or ETag')
        with request(url, origin, 'OPTIONS', {'Access-Control-Request-Method': 'GET',
                                            'Access-Control-Request-Headers': 'range,if-range'}) as response:
            cors(response, origin)
            if (response.status not in (200, 204) or not {'get', 'head', 'options'} <= tokens(response, 'Access-Control-Allow-Methods')
                    or not {'range', 'if-range'} <= tokens(response, 'Access-Control-Allow-Headers')):
                raise ValueError('Invalid CORS preflight')
        with request(url, origin, headers={'Range': f"bytes={entry['bytes']}-"}) as response:
            cors(response, origin)
            if response.status != 416 or response.headers.get('Content-Range') != f"bytes */{entry['bytes']}":
                raise ValueError('Invalid unsatisfiable range')


def local_file(config, path, entry):
    for mapping in config['roots']:
        if not path.startswith(mapping['prefix']):
            continue
        root = Path(mapping['directory']).resolve(strict=True)
        candidate = root / path.lstrip('/')
        if not candidate.resolve().is_relative_to(root):
            raise ValueError('Resource escapes local root')
        return candidate
    if objects := config.get('objects'):
        return Path(objects).resolve(strict=True) / entry['sha256']
    raise ValueError('No local mapping')


def scoped_files(files, config):
    games = config.get('originalGames', [])
    if not isinstance(games, list) or not all(isinstance(g, str) and re.fullmatch(r'[a-z0-9_-]+', g) for g in games):
        raise ValueError('Invalid originalGames')
    allowed = tuple(f'/games/{game}/' for game in games)
    excluded = tuple(config.get('excludePrefixes', []))
    return {path: entry for path, entry in files.items()
            if not path.startswith(excluded)
            and (not config.get('supportOnly') or not entry['original'] or path.startswith(allowed))}


def node(config):
    if config.get('catalogUrl'):
        with request(config['catalogUrl'], config['origins'][0]) as response:
            if response.status != 200:
                raise ValueError('Authority is unavailable')
            payload = response.read(8 * 1024**2 + 1)
            if len(payload) > 8 * 1024**2:
                raise ValueError('Authority catalog is too large')
            atomic(config['catalog'], validate_catalog(json.loads(payload)))
    authority = validate_catalog(read(config['catalog']))
    previous = read(config['receipt']) if Path(config['receipt']).exists() else {}
    config_id = identity({'config': config, 'code': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                          'serverConfig': [hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in config['serverConfig']]})
    proofs = previous.get('proofs', {}) if previous.get('configId') == config_id else {}
    expected = scoped_files(authority['files'], config)
    if not config.get('origins') or not config.get('serverConfig'):
        raise ValueError('Configure browser origins and all resource server configuration files')
    scheduled = scheduled_checks(proofs, expected, config)
    verified = {}
    errors = {}
    missing = []
    checked = 0

    def verify(item):
        path, entry = item
        try:
            file = local_file(config, path, entry)
            # Explicit content-addressed aliases may be outside the default root.
            if not file.is_file() and config.get('objects'):
                object_file = Path(config['objects']).resolve(strict=True) / entry['sha256']
                if object_file.is_file():
                    file = object_file
            if not file.is_file() and (config.get('availableOnly') or any(path.startswith(prefix) for prefix in config.get('availableOnlyPrefixes', []))):
                return path, None, None, False, 'not-hosted'
            if config.get('upstream') and (not file.is_file() or file.stat().st_size != entry['bytes']):
                synchronize(config['upstream'], path, file, entry, config['origins'][0])
            stat = file.stat()
            stamp = [str(file), stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns, entry['sha256']]
            if proofs.get(path, {}).get('stamp') == stamp:
                proof = proofs[path]
                if path in scheduled:
                    with file.open('rb') as stream:
                        first = stream.read(1)
                    check_http(config['origin'], path, {**entry, 'firstByte': first}, config['origins'])
                    proof = {**proof, 'checkedAt': time.time()}
                return path, {key: entry[key] for key in ('bytes', 'sha256')}, proof, path in scheduled, None
            with file.open('rb') as stream:
                first = stream.read(1)
                stream.seek(0)
                digest = hashlib.file_digest(stream, 'sha256').hexdigest()
            if digest != entry['sha256'] and config.get('upstream'):
                synchronize(config['upstream'], path, file, entry, config['origins'][0])
                stat = file.stat()
                with file.open('rb') as stream:
                    first = stream.read(1)
                    stream.seek(0)
                    digest = hashlib.file_digest(stream, 'sha256').hexdigest()
                stamp = [str(file), stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns, entry['sha256']]
            after = file.stat()
            if (stat.st_size != entry['bytes'] or digest != entry['sha256']
                    or (after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns)
                    != (stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)):
                raise ValueError('Local content mismatch')
            check_http(config['origin'], path, {**entry, 'firstByte': first}, config['origins'])
            return path, {key: entry[key] for key in ('bytes', 'sha256')}, {'stamp': stamp, 'checkedAt': time.time()}, True, None
        except (OSError, ValueError) as error:
            return path, None, None, True, str(error)

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        for path, entry, proof, changed, error in executor.map(verify, expected.items()):
            checked += changed
            if error:
                if error == 'not-hosted':
                    missing.append(path)
                else:
                    errors[path] = error
            else:
                verified[path] = {'entry': entry, 'proof': proof}
    if checked:
        for origin in config['origins']:
            try:
                with request(config['origin'] + '/games/__resource_contract_missing_' + authority['catalogId'], origin) as response:
                    cors(response, origin)
                    if response.status != 404:
                        raise ValueError('Missing resources must return 404')
            except (OSError, ValueError) as error:
                errors['error-response'] = str(error)
    if authority != read(config['catalog']):
        raise RuntimeError('Authority changed during node validation')
    report = dict(schema=SCHEMA, catalogId=authority['catalogId'], releaseId=authority['releaseId'], configId=config_id,
                  origin=config['origin'], verifiedAt=time.time(), checked=checked, errors=errors, missing=missing,
                  files={p: e['entry'] for p, e in verified.items()}, proofs={p: e['proof'] for p, e in verified.items()})
    atomic(config['report'], {k: v for k, v in report.items() if k != 'proofs'})
    if errors:
        raise RuntimeError(f'{len(errors)} resources failed verification; see {config["report"]}')
    atomic(config['output'], report['files'])
    atomic(config['receipt'], report)
    return {'resources': len(verified), 'checked': checked, 'catalogId': authority['catalogId']}


def synchronize(base, path, target, entry, origin):
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=target.parent)
    try:
        with os.fdopen(fd, 'wb') as stream, request(base.rstrip('/') + path, origin) as response:
            if response.status != 200:
                raise ValueError('Upstream resource is unavailable')
            digest = hashlib.sha256()
            size = 0
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > entry['bytes']:
                    raise ValueError('Upstream resource is too large')
                digest.update(chunk)
                stream.write(chunk)
        if size != entry['bytes'] or digest.hexdigest() != entry['sha256']:
            raise ValueError('Upstream resource identity mismatch')
        os.chmod(temporary, 0o644)
        os.replace(temporary, target)
    finally:
        Path(temporary).unlink(missing_ok=True)


def node_inventory(source, origin, authority):
    try:
        if source.get('inventoryUrl'):
            with request(source['inventoryUrl'], origin) as response:
                if response.status != 200:
                    raise ValueError('Node inventory is unavailable: ' + source['origin'])
                data = response.read(8 * 1024**2 + 1)
                if len(data) > 8 * 1024**2:
                    raise ValueError('Node inventory is too large')
                published = json.loads(data)
        elif source.get('supportOnly'):
            published = authority['files']
        else:
            raise ValueError('A node receipt is required')
        receipt = published.get('schema') == SCHEMA
        if receipt and (published['origin'] != source['origin'] or published.get('errors')):
            raise ValueError('Node receipt is incomplete or has the wrong origin')
        return published['files'] if receipt else published, receipt, None
    except (OSError, ValueError) as error:
        if source.get('required', True):
            raise
        return {}, False, str(error)


def routes(config):
    if filename := config.get('catalogConfig'):
        authority_config = read(filename)
        with open(authority_config['lock'], 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            catalog(authority_config)
    authority = validate_catalog(read(config['catalog']))
    results = []
    coverage = set()
    prepared = []
    for source in config['nodes']:
        inventory, receipt, source_error = node_inventory(source, config['origins'][0], authority)
        state_file = Path(source['state'])
        previous = read(state_file) if state_file.exists() else {}
        checked_config = identity({'node': source, 'origins': config['origins'], 'code': Path(__file__).read_text()})
        proofs = previous.get('proofs', {}) if previous.get('configId') == checked_config else {}
        scope = scoped_files(authority['files'], source)
        scheduled = scheduled_checks(proofs, scope, source)
        next_proofs = {}
        selected = {}
        checked = 0
        errors = {}

        def verify(item):
            path, entry = item
            actual = inventory.get(path)
            expected = {key: entry[key] for key in ('bytes', 'sha256')}
            if not actual or any(actual.get(key) != value for key, value in expected.items()):
                return path, None, False, None, None
            if receipt:
                return path, expected, False, None, None
            proof = proofs.get(path)
            if proof and proof.get('entry') != expected:
                proof = None
            if proof and path not in scheduled:
                error = proof.get('error')
                return path, None if error else expected, False, error, proof
            try:
                # Legacy node inventories have no verified receipt. Bootstrap only
                # newly advertised bytes. Rotate small protocol probes afterwards.
                if proof:
                    first = bytes.fromhex(proof['firstByte'])
                else:
                    with request(source['origin'] + path, config['origins'][0]) as response:
                        if response.status != 200:
                            raise ValueError('Cannot verify node content')
                        digest = hashlib.sha256()
                        count = 0
                        first = b''
                        while chunk := response.read(1024 * 1024):
                            if not first:
                                first = chunk[:1]
                            count += len(chunk)
                            if count > entry['bytes']:
                                raise ValueError('Node file exceeds expected size')
                            digest.update(chunk)
                    if count != entry['bytes'] or digest.hexdigest() != entry['sha256']:
                        raise ValueError('Node content identity mismatch')
                    proof = dict(entry=expected, firstByte=first.hex())
                check_http(source['origin'], path, {**entry, 'firstByte': first}, config['origins'])
                return path, expected, True, None, {**proof, 'checkedAt': time.time(), 'error': None}
            except (OSError, ValueError) as error:
                return path, None, True, str(error), {**proof, 'error': str(error), 'checkedAt': time.time()} if proof else None

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            for path, entry, changed, error, proof in executor.map(verify, scope.items()):
                checked += changed
                if proof:
                    next_proofs[path] = proof
                if error:
                    errors[path] = error
                if entry:
                    selected[path] = entry
        if errors:
            atomic(source['state'] + '.failed', errors)
            if source.get('required', True):
                raise RuntimeError('Node resource verification failed: ' + source['origin'])
            source_error = f'{len(errors)} resources failed public verification'
            # An optional game's outage must not withdraw verified support files.
            if source.get('supportOnly') and all(scope[path]['original'] for path in errors):
                selected = {path: item for path, item in selected.items() if not scope[path]['original']}
            else:
                selected = {}
        if authority != read(config['catalog']):
            raise RuntimeError('Authority changed during inventory preparation')
        prepared.append((source, selected, state_file, checked_config, next_proofs))
        coverage.update(selected)
        results.append(dict(origin=source['origin'], resources=len(selected), checked=checked,
                            missing=sorted(scope.keys() - selected.keys()), error=source_error))
    uncovered = sorted(p for p in authority['files'] if not p.startswith('/runtime/') and p not in coverage)
    report = dict(catalogId=authority['catalogId'], nodes=results, uncovered=uncovered)
    if uncovered:
        atomic(config['report'] + '.failed', report)
        raise RuntimeError(f'{len(uncovered)} resources have no verified download node')
    if authority != read(config['catalog']):
        raise RuntimeError('Authority changed during inventory preparation')
    for source, selected, state_file, checked_config, proofs in prepared:
        atomic(source['output'], selected)
        for output in source.get('exports', []):
            atomic(output, selected)
        atomic(state_file, dict(configId=checked_config, proofs=proofs, catalogId=authority['catalogId']))
    atomic(config['report'], report)
    return [{**item, 'missing': len(item['missing'])} for item in results]


if __name__ == '__main__':
    mode, filename = sys.argv[1:]
    config = read(filename)
    with open(config['lock'], 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        print(json.dumps({'catalog': catalog, 'node': node, 'routes': routes}[mode](config)), flush=True)
