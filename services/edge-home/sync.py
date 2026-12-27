#!/usr/bin/env python3
"""Publish one authoritative release to edge assets and private R2 objects."""
import base64
import concurrent.futures
import fcntl
import hashlib
import json
import mimetypes
import os
import pathlib
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

import httpx

EXCLUDED = {'runtime', 'games', 'shared', 'packages', '_sync'}
DOWNLOADABLE_ORIGINAL_GAMES = {'th01', 'th02', 'th03', 'th04', 'th05'}
MAX_STATIC_BYTES = 25 * 1024**2
HEADERS = ('/*\n  Strict-Transport-Security: max-age=31536000\n  Cache-Control: public, no-transform\n'
           '/\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n/index.html\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n/lobby\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n/lobby/\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n/lobby.html\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n'
           '/assets/*\n  Access-Control-Allow-Origin: *\n'
           '/app-shell-sw.js\n  Cache-Control: no-store, no-transform\n  Service-Worker-Allowed: /\n'
           '/runtime-program-sw.js\n  Cache-Control: no-store, no-transform\n'
           '/legacy-mount-retirement-sw.js\n  Cache-Control: no-store, no-transform\n'
           '/site.webmanifest\n  Content-Type: application/manifest+json\n/u/site.webmanifest\n  Content-Type: application/manifest+json\n'
           '/runtime/*\n  Cache-Control: public, max-age=3600, no-transform\n'
           '  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n'
           '  Access-Control-Allow-Origin: *\n'
           '  Access-Control-Allow-Methods: GET, HEAD, OPTIONS\n'
           '  Access-Control-Allow-Headers: Range, If-Range, If-None-Match\n'
           '  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges, ETag\n'
           '  X-Content-Type-Options: nosniff\n')
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def atomic_json(path, value):
    temporary = path.with_suffix('.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2))
    temporary.replace(path)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(source, tools):
    paths = sorted({*source.glob('*.package.json'), *[source / name for name in
        ('index.html', 'site-manifest.json', 'host-manifest.json', 'runtime-manifest.json',
         'release-catalog.json', 'deployment.json', 'release-manifest.json')]})
    identity = [(str(p.relative_to(source)), digest(p.read_bytes())) for p in paths]
    tool_files = {*tools.glob('*.mjs')}
    if (tools / 'sync.py').exists():
        tool_files.add(tools / 'sync.py')
    identity += [(p.name, digest(p.read_bytes())) for p in sorted(tool_files)]
    return digest(json.dumps([str(source), identity]).encode())


def guide_routes(files):
    for target in sorted(files):
        if re.fullmatch(r'/docs/multiplayer(?:/[A-Za-z0-9_-]+)?/index\.html', target):
            path = target.removesuffix('/index.html')
            yield path, target
            yield path + '/', target


def asset_redirects(files):
    lobby = '/lobby.html' if '/lobby.html' in files else '/index.html'
    guides = ''.join(f'{path} {target} 200\n' for path, target in guide_routes(files))
    return ('/ /index.html 200\n'
            f'/lobby {lobby} 200\n/lobby/ {lobby} 200\n'
            '/uptime /uptime/index.html 200\n/uptime/ /uptime/index.html 200\n'
            f'{guides}/u/site.webmanifest /site.webmanifest 200\n'
            '/u/:username /profile-entry.html 200\n/u/:username/ /profile-entry.html 200\n')


def static_files(source, *, file_backed=False):
    result = {}
    for folder, dirs, names in os.walk(source):
        current = pathlib.Path(folder)
        dirs[:] = [name for name in dirs if not name.startswith('.') and
                   not (current == source and name in EXCLUDED)]
        for name in names:
            if name.startswith('.') or name in ('_headers', '_redirects'):
                continue
            path = current / name
            if path.suffix.lower() in ('.zip', '.tar', '.7z', '.gz'):
                continue
            if not path.resolve().is_relative_to(source):
                raise ValueError('Static file escapes release: ' + str(path))
            if path.stat().st_size > MAX_STATIC_BYTES:
                raise ValueError('Static asset exceeds 25 MiB: ' + str(path))
            result['/' + path.relative_to(source).as_posix()] = path if file_backed else path.read_bytes()
    if '/index.html' not in result or not any(p.startswith('/assets/') for p in result):
        raise ValueError('Release has no application shell')
    if len(result) > 20000:
        raise ValueError('Static asset count exceeds free-plan limit')
    return result


def multipart(parts):
    boundary = 'eagler-' + uuid.uuid4().hex
    body = bytearray()
    for name, content, content_type, filename in parts:
        body.extend(('--' + boundary + '\r\nContent-Disposition: form-data; name="' + name + '"' +
                     ('; filename="' + filename + '"' if filename else '') +
                     '\r\nContent-Type: ' + content_type + '\r\n\r\n').encode())
        body.extend(content)
        body.extend(b'\r\n')
    body.extend(('--' + boundary + '--\r\n').encode())
    return bytes(body), 'multipart/form-data; boundary=' + boundary


class Cloudflare:
    def __init__(self, config):
        self.account = config['account']
        self.token = config['apiToken']
        proxy = config.get('apiProxy')
        self.client = httpx.Client(http2=True, proxy=proxy, trust_env=False, timeout=120)

    def call(self, suffix, method='GET', data=None, content_type='application/json', token=None, *, content_length=None):
        if content_length is None and data is not None and not isinstance(data, bytes) and not hasattr(data, 'read'):
            data = json.dumps(data).encode()
        headers = {'Authorization': 'Bearer ' + (token or self.token), 'Content-Type': content_type}
        if content_length is not None:
            headers['Content-Length'] = str(content_length)
        elif hasattr(data, 'read'):
            headers['Content-Length'] = str(os.fstat(data.fileno()).st_size)
        try:
            response = self.client.request(method, 'https://api.cloudflare.com/client/v4/' + suffix,
                                           content=data, headers=headers)
        except httpx.TimeoutException:
            # Activation timeouts must still enter the existing public outcome check.
            raise TimeoutError('Cloudflare API timed out') from None
        except httpx.RequestError as error:
            raise RuntimeError('Cloudflare transport failed: ' + type(error).__name__) from None
        try:
            value = response.json()
        except ValueError:
            value = {}
        # Error responses can contain credentials or upload JWTs; report API codes only.
        codes = [e.get('code') for e in (value.get('errors') or [])]
        if response.is_error:
            raise RuntimeError('Cloudflare HTTP ' + str(response.status_code) + ' codes=' + str(codes))
        if not value.get('success'):
            raise RuntimeError('Cloudflare API codes=' + str(codes))
        return value.get('result')


def check_free_plan(cf, config):
    subscriptions = cf.call('accounts/' + config['account'] + '/subscriptions')
    if any('worker' in str(s.get('rate_plan', {})).lower() for s in subscriptions):
        raise RuntimeError('Workers Free required for bounded resource reads')
    prefix = 'accounts/' + config['account'] + '/r2/buckets/' + config['bucket'] + '/domains/'
    if cf.call(prefix + 'managed')['enabled'] or any(d['enabled'] for d in cf.call(prefix + 'custom')['domains']):
        raise RuntimeError('Resource bucket must stay private')


def verify_file(path, entry):
    if not path.is_file() or path.stat().st_size != entry['bytes']:
        return False
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest() == entry['sha256']


def download_resource(source, relative, entry, origins, destination, local_sources=()):
    if '..' in pathlib.PurePosixPath(relative).parts or not relative.startswith(('games/', 'shared/', 'runtime/')):
        raise ValueError('Unsafe resource path')
    local = source / relative
    if verify_file(local, entry):
        return local
    for mapping in local_sources:
        prefix = mapping['prefix']
        if relative.startswith(prefix):
            root = pathlib.Path(mapping['directory']).resolve()
            local = (root / relative[len(prefix):]).resolve()
            if local.is_relative_to(root) and verify_file(local, entry):
                return local
    for origin in origins:
        if not origin.startswith('https://'):
            raise ValueError('HTTPS resource origin required')
        try:
            request = urllib.request.Request(origin + '/' + urllib.parse.quote(relative),
                                             headers={'User-Agent': 'curl/8.14.1'})
            with OPENER.open(request, timeout=120) as response:
                if response.status != 200 or int(response.headers.get('Content-Length', -1)) != entry['bytes']:
                    continue
                with destination.open('wb') as output:
                    while chunk := response.read(1024 * 1024):
                        output.write(chunk)
            if verify_file(destination, entry):
                return destination
        except (OSError, urllib.error.URLError):
            pass
    raise RuntimeError('No verified source for ' + relative)


def runtime_static_files(config, source, catalog, work, *, file_backed=False):
    """Only declared, content-verified Runtime files enter static publication."""
    files, remaining, contents = {}, {}, {}
    for path, entry in catalog.items():
        if not path.startswith('/runtime/') or entry['bytes'] > MAX_STATIC_BYTES:
            remaining[path] = entry
            continue
        if entry['sha256'] not in contents:
            local = download_resource(source, path.lstrip('/'), entry,
                config['resourceOrigins'], work / ('runtime-' + entry['sha256']),
                config.get('localResourceSources', []))
            contents[entry['sha256']] = local if file_backed else local.read_bytes()
        if asset_size(contents[entry['sha256']]) != entry['bytes']:
            raise ValueError('Conflicting Runtime size for ' + path)
        files[path] = contents[entry['sha256']]
    return files, remaining


def sync_objects(config, source, catalog, work):
    import boto3
    from botocore.config import Config
    s3 = boto3.client('s3', endpoint_url='https://' + config['account'] + '.r2.cloudflarestorage.com',
        region_name='auto', aws_access_key_id=config['accessKeyId'],
        aws_secret_access_key=config['secretAccessKey'], config=Config(
            signature_version='s3v4', proxies={}, connect_timeout=15, read_timeout=120,
            request_checksum_calculation='when_required', response_checksum_validation='when_required',
            retries={'max_attempts': 3}))
    bucket = config['bucket']
    existing = {o['Key']: o['Size'] for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket)
                for o in page.get('Contents', [])}
    unique = {}
    for path, entry in catalog.items():
        unique.setdefault(entry['key'], (path, entry))
    missing = [(path, e) for key, (path, e) in unique.items() if existing.get(key) != e['bytes']]
    projected = sum(existing.values()) + sum(e['bytes'] - existing.get(e['key'], 0) for _, e in missing)
    if projected > config['maxStorageBytes']:
        raise RuntimeError('Configured storage ceiling exceeded')

    def upload(item):
        path, entry = item
        temporary = work / entry['sha256']
        local = download_resource(source, path.lstrip('/'), entry, config['resourceOrigins'], temporary,
                                  config.get('localResourceSources', []))
        print(json.dumps({'uploading': path, 'bytes': entry['bytes']}), flush=True)
        with local.open('rb') as stream:
            md5 = hashlib.file_digest(stream, 'md5').digest()
        with local.open('rb') as body:
            result = s3.put_object(Bucket=bucket, Key=entry['key'], Body=body,
                ContentLength=entry['bytes'], ContentMD5=base64.b64encode(md5).decode(),
                ContentType=entry['contentType'], Metadata={'sha256': entry['sha256']},
                CacheControl='public, max-age=31536000, immutable')
        if result['ETag'].strip('"') != md5.hex():
            raise RuntimeError('R2 upload checksum mismatch')
        head = s3.head_object(Bucket=bucket, Key=entry['key'])
        if head['ContentLength'] != entry['bytes'] or head.get('Metadata', {}).get('sha256') != entry['sha256']:
            raise RuntimeError('R2 object identity mismatch')
        if temporary.exists():
            temporary.unlink()
        return entry['bytes']

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        uploaded = sum(pool.map(upload, missing))
    print(json.dumps({'resourceObjects': len(unique), 'uploadedObjects': len(missing),
                      'uploadedBytes': uploaded, 'storageBytes': projected}), flush=True)
    return {'objects': len(unique), 'uploadedObjects': len(missing), 'uploadedBytes': uploaded,
            'storageBytes': projected}


def asset_chunks(asset):
    if isinstance(asset, pathlib.Path):
        with asset.open('rb') as stream:
            # Multiples of three preserve base64 identity across chunks.
            while chunk := stream.read(3 * 65536):
                yield chunk
    else:
        yield asset


def asset_size(asset):
    return asset.stat().st_size if isinstance(asset, pathlib.Path) else len(asset)


def upload_assets(cf, prefix, files):
    manifest, by_hash = {}, {}
    for path, data in files.items():
        hasher = hashlib.sha256()
        for chunk in asset_chunks(data):
            hasher.update(base64.b64encode(chunk))
        hasher.update(pathlib.PurePosixPath(path).suffix.encode())
        asset_hash = hasher.hexdigest()[:32]
        manifest[path] = {'hash': asset_hash, 'size': asset_size(data)}
        by_hash[asset_hash] = (path, data)
    session = cf.call(prefix + '/assets-upload-session', 'POST', {'manifest': manifest})
    completion = session['jwt']
    for bucket in session.get('buckets', []):
        boundary = 'eagler-' + uuid.uuid4().hex
        mime = {'.wasm': 'application/wasm', '.js': 'application/javascript',
                '.mjs': 'application/javascript', '.css': 'text/css; charset=utf-8',
                '.json': 'application/json'}
        parts = []
        for h in bucket:
            path, data = by_hash[h]
            content_type = mime.get(pathlib.PurePosixPath(path).suffix) or mimetypes.guess_type(path)[0] or 'application/octet-stream'
            header = ('--' + boundary + '\r\nContent-Disposition: form-data; name="' + h +
                      '"; filename="' + h + '"\r\nContent-Type: ' + content_type + '\r\n\r\n').encode()
            parts.append((header, data))
        ending = ('--' + boundary + '--\r\n').encode()
        length = len(ending) + sum(len(header) + 4 * ((asset_size(data) + 2) // 3) + 2 for header, data in parts)

        def body():
            for header, data in parts:
                yield header
                for chunk in asset_chunks(data):
                    yield base64.b64encode(chunk)
                yield b'\r\n'
            yield ending

        response = cf.call('accounts/' + cf.account + '/workers/assets/upload?base64=true',
            'POST', body(), 'multipart/form-data; boundary=' + boundary, session['jwt'], content_length=length)
        if response.get('jwt'):
            completion = response['jwt']
    return completion


def verify_resource_route(payload, path, asset, host):
    if (payload.get('schema') != 'eagler-touhou/resource-routes/1' or
            payload.get('path') != urllib.parse.urlsplit(path).path or
            payload.get('bytes') != asset['bytes'] or payload.get('sha256') != asset['sha256'] or
            payload.get('sources') != ['https://' + host + path]):
        raise RuntimeError('Edge resource route mismatch: ' + path)


def verify_public_contract(files, catalog, public_host, blocked=()):
    from concurrent.futures import ThreadPoolExecutor
    site = json.loads(b''.join(asset_chunks(files['/site-manifest.json'])))
    manifest = json.loads(b''.join(asset_chunks(files['/runtime-manifest.json'])))
    checks = [('/', '/index.html', True), ('/site-manifest.json', '/site-manifest.json', False),
              ('/runtime-manifest.json', '/runtime-manifest.json', False)]
    if '/lobby.html' in files:
        checks.extend((path, '/lobby.html', True) for path in ('/lobby', '/lobby/'))
    checks.extend((path, target, False) for path, target in guide_routes(files))
    for group in manifest['groups']:
        generation = group['current']
        prefix = '/' + group['root'] + generation['generation'] + '/'
        for name, isolated in ((generation['entry'], True), ('runtime-generation.json', False)):
            path = prefix + name
            checks.append((path, path, isolated))
    for game in site['games'].values():
        for language in game.get('languages', []):
            if language.get('pack'):
                path = '/' + language['pack']['url']
                checks.append((path, None, False))
        if packs := game.get('th128LanguagePacks'):
            paths = list(packs['normal'].values())
            if packs.get('multiplayer'):
                paths.append(packs['multiplayer'])
            for path in paths:
                checks.append(('/' + path, None, False))
                directory = '/' + path.rsplit('/', 1)[0] + '/objects/'
                checks.extend((part, None, False) for part in catalog if part.startswith(directory))

    samples = {next((path for path in sorted(blocked) if re.search(pattern, path)), None)
               for pattern in (r'\.(?:dat|data|hdi|fdi|img)$', r'\.(?:ogg|wav|mid)$', r'\.bin$')} - {None}
    checks.extend((path, None, False) for path in sorted(samples))
    for game_id, game in site['games'].items():
        if game.get('gameDataImportOnly') is not False:
            continue
        paths = sorted(path for path in catalog if path.startswith('/games/' + game_id + '/'))
        for pattern in (r'\.(?:dat|data)$', r'\.gz$', r'\.(?:ogg|wav|mid)$'):
            path = next((path for path in paths if re.search(pattern, path)), None)
            if path:
                checks.append((path, None, False))

    def check(item, attempt=0):
        path, source, isolated = item
        headers = {'User-Agent': 'curl/8.14.1'}
        if source is None:
            headers['Range'] = 'bytes=0-0'
        try:
            with OPENER.open(urllib.request.Request('https://' + public_host + path, headers=headers), timeout=18) as response:
                if path in samples:
                    raise ValueError('Original resource still accessible: ' + path)
                if isolated and (response.headers.get('Cross-Origin-Opener-Policy') != 'same-origin'
                                 or response.headers.get('Cross-Origin-Embedder-Policy') != 'require-corp'):
                    raise ValueError('missing cross-origin isolation headers')
                if source is None:
                    if (response.status != 206 or response.headers.get('Cross-Origin-Resource-Policy') != 'cross-origin'
                        or response.headers.get('Access-Control-Allow-Origin') != '*'
                        or response.headers.get('Timing-Allow-Origin') != '*'
                        or response.headers.get('Content-Range') != 'bytes 0-0/' + str(catalog[path]['bytes'])):
                        raise ValueError('invalid language range or resource headers')
                elif response.read() != b''.join(asset_chunks(files[source])):
                    raise ValueError('published file differs from release')
        except Exception as error:
            if path in samples and isinstance(error, urllib.error.HTTPError) and error.code == 404:
                error.close()
                return
            if (isinstance(error, (urllib.error.URLError, ConnectionError, TimeoutError))
                    and not isinstance(error, urllib.error.HTTPError) and attempt < 2):
                time.sleep(1)
                return check(item, attempt + 1)
            return f'{path}: {error}'
    with ThreadPoolExecutor(max_workers=8) as executor:
        errors = [error for error in executor.map(check, checks) if error]
    if errors:
        raise RuntimeError('CRITICAL: Edge publication rejected: ' + '; '.join(errors))
    return len(checks)


def probe_command(config):
    command = config.get('probeCommand')
    if command is None:
        return None
    if not isinstance(command, list) or not command or not all(isinstance(value, str) and value for value in command):
        raise ValueError('Configure probeCommand for the external release verifier')
    return command


def verify_edge(config, files, catalog=None):
    checks = ['/index.html', '/site-manifest.json', '/runtime-manifest.json',
              '/app-shell-sw.js', '/edge-release.json']
    dependencies = set()
    for value in re.findall(r'(?:src|href)=[\"\']([^\"\']+)', b''.join(asset_chunks(files['/index.html'])).decode()):
        url = urllib.parse.urlsplit(value)
        if not url.scheme and not url.netloc and pathlib.PurePosixPath(url.path).suffix in ('.js', '.mjs', '.css'):
            dependencies.add('/' + str(pathlib.PurePosixPath(url.path)).lstrip('/'))
    checks += sorted(dependencies)
    if '/uptime/index.html' in files:
        checks += ['/uptime/index.html', '/uptime/']
    profile_probe = '/u/account-routing-probe'
    if '/profile-entry.html' in files:
        checks.append(profile_probe)
    # Cover each Runtime group/retained generation with a full download probe.
    # Full object hashes were checked before upload; sample one WASM per directory.
    checks += sorted(path for path in files if path.startswith('/runtime/') and path.endswith('.wasm'))
    expected = {}
    for path in checks:
        source_path = {'/uptime/': '/uptime/index.html', profile_probe: '/profile-entry.html'}.get(path, path)
        if source_path not in files:
            raise RuntimeError('Missing shell dependency: ' + source_path)
        expected_hash = hashlib.sha256()
        for chunk in asset_chunks(files[source_path]):
            expected_hash.update(chunk)
        expected[path] = expected_hash.hexdigest()
    command = probe_command(config)
    if command:
        remote = subprocess.run(command, input=json.dumps({'paths': expected, 'originAddresses': config['originAddresses']}),
            stdout=subprocess.PIPE, text=True, check=True, timeout=720)
        verified = json.loads(remote.stdout)
    else:
        address = socket.gethostbyname(config['edgeProbeHost'])
        if address in config['originAddresses']:
            raise RuntimeError('Edge verification resolved to origin')
        host = config['publicHost']
        for path, sha256 in expected.items():
            for attempt in range(6):
                result = subprocess.run(['curl', '--noproxy', '*', '-fsS', '--connect-timeout', '10',
                    '--max-time', '30', '--resolve', host + ':443:' + address, 'https://' + host + path], capture_output=True)
                if result.returncode == 0 and digest(result.stdout) == sha256:
                    break
                time.sleep(5)
            else:
                raise RuntimeError('Edge content mismatch: ' + path)
        verified = {'verifiedFiles': len(expected), 'edgeAddress': address}
    if verified['verifiedFiles'] != len(expected):
        raise RuntimeError('Incomplete HK edge verification')
    address = socket.gethostbyname(config['edgeProbeHost'])
    if address in config['originAddresses']:
        raise RuntimeError('Edge verification resolved to origin')
    route_checks = []
    for prefix in ('/games/', '/shared/'):
        path = next((p for p in sorted(catalog or {}) if p.startswith(prefix)), None)
        if path:
            route_checks.append(path)
    language = next((p for p in sorted(catalog or {}) if '/language/' in p), None)
    if language:
        route_checks.append(language + '?v=' + catalog[language]['sha256'])
    for path in route_checks:
        result = subprocess.run(['curl', '--noproxy', '*', '-fsS', '--connect-timeout', '10',
            '--max-time', '30', '--resolve', config['edgeProbeHost'] + ':443:' + address,
            'https://' + config['edgeProbeHost'] + '/_eagler/resource-routes?' + urllib.parse.urlencode({'path': path})],
            capture_output=True, check=True)
        verify_resource_route(json.loads(result.stdout), path, catalog[urllib.parse.urlsplit(path).path], config['edgeProbeHost'])
    return {**verified, 'verifiedResourceRoutes': len(route_checks)}


def prepare_import_only_files(files, source):
    """Publish PC-98 originals and support files; other originals require import."""
    blocked = set()
    descriptors = {}
    for path in ('/site-manifest.json', '/host-manifest.json'):
        manifest = json.loads(b''.join(asset_chunks(files[path])))
        shared = manifest['shared']
        shared['resourceMode'] = 'hosted'
        shared['gameDataImportOnly'] = True
        shared.pop('gameDataFallback', None)
        fonts = {}
        for game_id, game in manifest['games'].items():
            game['gameDataImportOnly'] = game_id not in DOWNLOADABLE_ORIGINAL_GAMES
            if game['gameDataImportOnly']:
                game['gameData'].pop('source', None)
                extra = game.pop('th075MultiplayerAssets', None)
                if extra:
                    blocked.add('/' + extra['path'].lstrip('/'))
                music = game.get('music')
                if music:
                    ogg = music.pop('ogg', {}) or {}
                    base = urllib.parse.urljoin('/', ogg.get('base') or './')
                    blocked.update(urllib.parse.urlsplit(urllib.parse.urljoin(base, name)).path for name in ogg.get('files', []))
                    music.pop('wav', None)
                    midi = music.get('midi')
                    if midi is not None:
                        for field in ('files', 'sizes', 'sha256'):
                            if field in midi:
                                midi[field] = []
                        midi['supported'] = False
            if not game.get('package'):
                continue
            name = game['package']['descriptor']
            if name not in descriptors:
                candidate = (source / name).resolve(strict=True)
                if not candidate.is_relative_to(source.resolve()):
                    raise ValueError('Package descriptor escapes release')
                descriptors[name] = json.loads(candidate.read_text())
            descriptor = descriptors[name]
            for file in descriptor['files'].values():
                target = file.get('target')
                if target in ('/msgothic.ttc', '/fonts/msgothic.ttc'):
                    fonts.setdefault('vanillaFont', file['source'])
                if target in ('/unifont.otf', '/fonts/unifont.otf'):
                    fonts.setdefault('unicodeFont', file['source'])
            if not game['gameDataImportOnly']:
                continue
            ids = {descriptor.get('runtimeRequirement', {}).get('dataFile', 'game-data')}
            data_target = '/' + game['gameData']['path'].lstrip('/')
            ids.update(id for id, file in descriptor['files'].items() if file.get('target') == data_target)
            for component in descriptor['components'].values():
                kind = component['type']
                if (kind.startswith('pc98-') or kind in ('music', 'ogg', 'midi', 'wav')
                        or kind == 'resource' and descriptor.get('runtimeRequirement', {}).get('th075Resources') == 1):
                    ids.update(component.get('files', []))
                    ids.update(entry['file'] for entry in component.get('entries', []))
            descriptor_url = '/' + name.lstrip('/')
            for file_id in ids:
                entry = descriptor['files'].get(file_id)
                if entry is None:
                    continue
                for resource in (entry, *entry.get('parts', [])):
                    url = urllib.parse.urlsplit(urllib.parse.urljoin(descriptor_url, resource['source']))
                    if url.scheme or url.netloc or url.query or url.fragment or not url.path.startswith('/'):
                        raise ValueError('Invalid original resource path in Package descriptor')
                    blocked.add(url.path)
        for key in ('vanillaFont', 'unicodeFont'):
            shared[key] = shared.get(key) or fonts.get(key)
            if not isinstance(shared[key], str) or not shared[key]:
                raise ValueError('Hosted Site Manifest is missing shared font: ' + key)
        files[path] = json.dumps(manifest, ensure_ascii=False).encode()
    for path in blocked:
        files.pop(path, None)
    return blocked


def prepare_app_shell(files):
    """Bind the copied offline shell to this publication's transformed bytes."""
    if '/app-shell-sw.js' not in files:
        return
    worker = b''.join(asset_chunks(files['/app-shell-sw.js'])).decode()
    declaration = re.search(r'\bconst PRECACHE_MANIFEST\s*=\s*', worker)
    build = re.search(r'\bbuild:\s*"([a-f0-9]{20})"', worker)
    if not declaration or not build:
        raise ValueError('Cannot identify the published App Shell manifest and build')
    entries, length = json.JSONDecoder().raw_decode(worker[declaration.end():])
    if not isinstance(entries, list) or not entries:
        raise ValueError('Invalid published App Shell manifest')
    for entry in entries:
        relative = entry['url']
        path = '/index.html' if relative == './' else '/' + relative.removeprefix('./')
        if path not in files:
            raise ValueError('Missing App Shell publication file: ' + path)
        hasher = hashlib.sha256()
        for chunk in asset_chunks(files[path]):
            hasher.update(chunk)
        entry['revision'] = hasher.hexdigest()
    manifest = json.dumps(entries, separators=(',', ':'))
    worker = worker[:declaration.end()] + manifest + worker[declaration.end() + length:]
    build_id = digest(worker.encode())[:20]
    worker = worker.replace(build[1], build_id)
    files['/app-shell-sw.js'] = worker.encode()


def sync(config):
    tools = pathlib.Path(__file__).resolve().parent
    state_dir = pathlib.Path(config['stateDirectory'])
    source = pathlib.Path(config['source']).resolve(strict=True)
    identity = fingerprint(source, tools)
    state_path = state_dir / 'published.json'
    previous = json.loads(state_path.read_text()) if state_path.exists() else {}
    unchanged = previous.get('fingerprint') == identity
    cf = Cloudflare(config)
    prefix = 'accounts/' + config['account'] + '/workers/scripts/' + config['worker']
    active = cf.call(prefix + '/deployments')['deployments'][0]['versions']
    if unchanged and 'r2Catalog' in previous and active == previous.get('versions'):
        with tempfile.TemporaryDirectory(prefix='repair-', dir=state_dir) as temporary:
            objects = sync_objects(config, source, previous['r2Catalog'], pathlib.Path(temporary))
        if pathlib.Path(config['source']).resolve() != source or fingerprint(source, tools) != identity:
            raise RuntimeError('Authoritative release changed during edge repair; retry latest')
        atomic_json(state_path, {**previous, 'reconciledAt': time.time(), 'repairedObjects': objects['uploadedObjects'],
                                'storageBytes': objects['storageBytes']})
        print(json.dumps({'unchanged': True, 'repairedObjects': objects['uploadedObjects'],
                          'uploadedBytes': objects['uploadedBytes']}), flush=True)
        return
    public_host = config['publicHost']
    probe_command(config)
    files = static_files(source, file_backed=True)
    blocked = prepare_import_only_files(files, source)
    check_free_plan(cf, config)
    before = previous['versions'] if unchanged and previous.get('versions') else active
    if len(before) != 1 or before[0]['percentage'] != 100:
        raise RuntimeError('A single active edge version is required')
    with tempfile.TemporaryDirectory(prefix='candidate-', dir=state_dir) as temporary:
        work = pathlib.Path(temporary)
        catalog_path = work / 'resource-catalog.json'
        subprocess.run(['node', str(tools / 'build-resource-catalog.mjs'), '--site=' + str(source),
                        '--resource-origins=' + json.dumps(config.get('resourceOrigins', [])),
                        '--output=' + str(catalog_path)], check=True)
        catalog = json.loads(catalog_path.read_text())
        runtime_files, r2_catalog = runtime_static_files(config, source, catalog, work, file_backed=True)
        r2_catalog = {path: entry for path, entry in r2_catalog.items() if path not in blocked}
        objects = sync_objects(config, source, r2_catalog, work)
        files.pop('/ui-review.html', None)
        files.update(runtime_files)
        manifest = json.loads((source / 'runtime-manifest.json').read_text())
        for group in manifest['groups']:
            for generation in [group['current'], *group.get('previous', [])]:
                path = '/' + group['root'] + generation['generation'] + '/runtime-generation.json'
                files[path] = json.dumps({'schema': 'eagler-touhou/runtime-generation/1',
                    'protocol': manifest['protocol'], 'root': group['root'], **generation}).encode()

        if len(files) >= 20000:
            raise ValueError('Static publication exceeds free-plan asset count')
        # This marker provides the published source identity without changing the launcher.
        files['/edge-release.json'] = json.dumps({'fingerprint': identity, 'release': source.name}).encode()
        prepare_app_shell(files)
        completion = upload_assets(cf, prefix, files)
        if pathlib.Path(config['source']).resolve() != source or fingerprint(source, tools) != identity:
            raise RuntimeError('Authoritative release changed during edge preparation; retry latest')
        metadata = {'main_module': 'edge-entry.mjs', 'compatibility_date': '2026-10-19',
            'annotations': {'workers/message': '主站同步 ' + source.name[:100]},
            'bindings': [{'type': 'r2_bucket', 'name': 'RESOURCES', 'bucket_name': config['bucket']},
                         {'type': 'plain_text', 'name': 'RESOURCE_ENABLED', 'text': 'true'},
                         {'type': 'plain_text', 'name': 'RESOURCE_LIMIT_MODE', 'text': 'workers-free'}],
            'assets': {'jwt': completion, 'config': {'html_handling': 'none',
                'not_found_handling': 'none', '_headers': HEADERS, '_redirects': asset_redirects(files)}}}
        entry = ('import { createEdgeHandler } from "./worker.mjs";\nexport default createEdgeHandler(' +
                 json.dumps(catalog, separators=(',', ':')) + ', ' + json.dumps(sorted(blocked)) + ');\n').encode()
        parts = [('metadata', json.dumps(metadata).encode(), 'application/json', None),
                 ('edge-entry.mjs', entry, 'application/javascript+module', 'edge-entry.mjs')]
        parts += [(name, (tools / name).read_bytes(), 'application/javascript+module', name)
                  for name in ['worker.mjs', 'resource-gateway.mjs']]
        body, content_type = multipart(parts)
        try:
            cf.call(prefix, 'PUT', body, content_type)
        except TimeoutError:
            # The API can time out after activating the Worker. Check the
            # release marker before retrying a write with an unknown outcome.
            with OPENER.open('https://' + public_host + '/edge-release.json?fingerprint=' + identity,
                             timeout=20) as response:
                if json.load(response).get('fingerprint') != identity:
                    raise RuntimeError('Cloudflare activation could not be confirmed')
        try:
            verification = verify_edge(config, files, catalog)
            verification["publicContractChecks"] = verify_public_contract(files, catalog, public_host, blocked)
        except Exception:
            cf.call(prefix + '/deployments', 'POST', {'strategy': 'percentage', 'versions': before})
            raise
        deployed = cf.call(prefix + '/deployments')['deployments'][0]
        atomic_json(state_path, {'fingerprint': identity, 'source': str(source), 'publishedAt': time.time(),
            'versions': deployed['versions'], 'previousVersions': before, 'staticFiles': len(files),
            'resourcePaths': len(catalog), 'staticRuntimeFiles': len(runtime_files),
            'r2ResourcePaths': len(r2_catalog), 'r2Catalog': r2_catalog, **objects, **verification})
        print(json.dumps({'published': source.name, 'fingerprint': identity,
                          'versions': deployed['versions'], **verification}), flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    config = json.loads(pathlib.Path(sys.argv[1]).read_text())
    state_dir = pathlib.Path(config['stateDirectory'])
    state_dir.mkdir(parents=True, exist_ok=True)
    with (state_dir / 'sync.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        sync(config)
