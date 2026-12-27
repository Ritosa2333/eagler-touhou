import json
import io
import pathlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import sys
import types

if sys.platform == 'win32':
    sys.modules.setdefault('fcntl', types.ModuleType('fcntl'))

import sync


class SyncTests(unittest.TestCase):
    def test_public_contract_retries_connection_failure_and_still_compares_content(self):
        files={'/index.html':b'index','/site-manifest.json':b'{"games":{}}','/runtime-manifest.json':b'{"groups":[]}'}
        attempts={}
        accessible=False
        def open_request(request, **kwargs):
            path=sync.urllib.parse.urlsplit(request.full_url).path
            attempts[path]=attempts.get(path,0)+1
            if path in ('/','/game.dat') and attempts[path]==1:
                raise sync.urllib.error.URLError('connection reset')
            if path=='/game.dat':
                if accessible:
                    return io.BytesIO(b'private data')
                raise sync.urllib.error.HTTPError(request.full_url,404,'Not Found',{},None)
            response=io.BytesIO(files['/index.html' if path=='/' else path])
            response.headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}
            return response
        with patch.object(sync.OPENER,'open',side_effect=open_request),patch.object(sync.time,'sleep'):
            self.assertEqual(sync.verify_public_contract(files, {}, 'public.example.invalid', blocked={'/game.dat'}),4)
            accessible=True
            with self.assertRaisesRegex(RuntimeError,'Original resource still accessible'):
                sync.verify_public_contract(files, {}, 'public.example.invalid', blocked={'/game.dat'})
        self.assertEqual(attempts['/game.dat'],3)

    def test_short_lobby_routes_use_the_available_document(self):
        for files, target in (({}, '/index.html'), ({'/lobby.html': b'lobby'}, '/lobby.html')):
            rules = [line.split() for line in sync.asset_redirects(files).splitlines()]
            for path in ('/lobby', '/lobby/'):
                self.assertIn([path, target, '200'], rules)

    def test_guide_addresses_follow_published_chapters(self):
        files = {'/docs/multiplayer/index.html': b'start', '/docs/multiplayer/th09/index.html': b'topic',
                 '/docs/private/index.html': b'other', '/assets/other/index.html': b'asset'}
        rules = [line.split() for line in sync.asset_redirects(files).splitlines()]
        for path in ('/docs/multiplayer', '/docs/multiplayer/th09'):
            for address in (path, path + '/'):
                self.assertIn([address, path + '/index.html', '200'], rules)
        addresses = {row[0] for row in rules}
        self.assertTrue(addresses.isdisjoint({'/docs/private', '/assets/other', '/docs/multiplayer/th06'}))

    def test_public_contract_rejects_a_different_page_at_any_lobby_or_guide_address(self):
        files = {'/index.html': b'library', '/lobby.html': b'lobby',
                 '/docs/multiplayer/index.html': b'start', '/docs/multiplayer/th09/index.html': b'topic',
                 '/site-manifest.json': b'{"games":{}}', '/runtime-manifest.json': b'{"groups":[]}'}
        aliases = {'/lobby': '/lobby.html', '/lobby/': '/lobby.html'}
        for path in ('/docs/multiplayer', '/docs/multiplayer/th09'):
            aliases[path] = aliases[path + '/'] = path + '/index.html'
        routes = {'/': '/index.html', **aliases}

        def open_request(request, **kwargs):
            path = sync.urllib.parse.urlsplit(request.full_url).path
            response = io.BytesIO(files[routes.get(path, path)])
            response.headers = {'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp'}
            return response

        with patch.object(sync.OPENER, 'open', side_effect=open_request):
            sync.verify_public_contract(files, {}, 'public.example.invalid')
            for path in aliases:
                with patch.dict(routes, {path: '/index.html'}), self.assertRaises(RuntimeError):
                    sync.verify_public_contract(files, {}, 'public.example.invalid')

    def test_offline_shell_uses_transformed_policy_and_a_distinct_cache_generation(self):
        old = 'a' * 20
        entries = [{'url': path, 'revision': 'b' * 64} for path in ('index.html', './', 'site-manifest.json', 'host-manifest.json')]
        source = 'const CACHE_NAME = "shell-' + old + '";\nconst PRECACHE_MANIFEST = ' + json.dumps(entries) + ';\nconst status = {build: "' + old + '"};'
        files = {'/app-shell-sw.js': source.encode(), '/index.html': b'<html>shell</html>',
                 '/site-manifest.json': b'{"shared":{"gameDataImportOnly":true}}',
                 '/host-manifest.json': b'{"shared":{"gameDataImportOnly":true}}'}
        sync.prepare_app_shell(files)
        worker = files['/app-shell-sw.js'].decode()
        self.assertNotIn(old, worker)
        declaration = sync.re.search(r'const PRECACHE_MANIFEST\s*=\s*', worker)
        updated, _ = json.JSONDecoder().raw_decode(worker[declaration.end():])
        for entry in updated:
            path = '/index.html' if entry['url'] == './' else '/' + entry['url']
            self.assertEqual(entry['revision'], sync.digest(files[path]))
        with self.assertRaisesRegex(ValueError, 'Cannot identify'):
            sync.prepare_app_shell({'/app-shell-sw.js': b'unknown worker format'})

    def test_api_proxy_does_not_change_public_verification_transport(self):
        public_opener = sync.OPENER
        with sync.httpx.Client(transport=sync.httpx.MockTransport(
                lambda request: sync.httpx.Response(200, json={'success':True,'result':{'ok':True}}))) as transport:
            with patch.object(sync.httpx, 'Client', return_value=transport) as build:
                client = sync.Cloudflare({'account':'test','apiToken':'test','apiProxy':'http://localhost:17890'})
                self.assertEqual(client.call('test'), {'ok':True})
                build.assert_called_once_with(http2=True, proxy='http://localhost:17890', trust_env=False, timeout=120)
        self.assertIs(sync.OPENER, public_opener)

    def test_api_transport_preserves_large_manifest_and_streamed_upload(self):
        received = []
        def respond(request):
            received.append((request.headers, request.read()))
            return sync.httpx.Response(200, json={'success':True,'errors':None,'result':{'jwt':'complete'}})
        with sync.httpx.Client(transport=sync.httpx.MockTransport(respond)) as transport:
            with patch.object(sync.httpx, 'Client', return_value=transport):
                client = sync.Cloudflare({'account':'test','apiToken':'api-token'})
            manifest = {'manifest':{'/asset-'+str(i):{'hash':'a'*32,'size':i} for i in range(10000)}}
            client.call('worker/assets-upload-session', 'POST', manifest)
            self.assertEqual(json.loads(received[0][1]), manifest)
            self.assertGreater(len(received[0][1]), 700000)
            payload = (chunk for chunk in (b'first', b'second'))
            self.assertEqual(client.call('upload', 'POST', payload, 'multipart/form-data',
                                        'upload-token', content_length=11), {'jwt':'complete'})
            headers, body = received[1]
            self.assertEqual(body, b'firstsecond')
            self.assertEqual(headers['Content-Length'], '11')
            self.assertEqual(headers['Authorization'], 'Bearer upload-token')
            self.assertNotIn('Transfer-Encoding', headers)

    def test_api_timeout_and_error_messages_do_not_expose_credentials(self):
        def respond(request):
            if request.url.path.endswith('/timeout'):
                raise sync.httpx.ReadTimeout('secret-token', request=request)
            if request.url.path.endswith('/disconnect'):
                raise sync.httpx.RemoteProtocolError('secret-token', request=request)
            return sync.httpx.Response(403, json={'success':False,'errors':[{'code':10000,'message':'secret-token'}]})
        with sync.httpx.Client(transport=sync.httpx.MockTransport(respond)) as transport:
            with patch.object(sync.httpx, 'Client', return_value=transport):
                client = sync.Cloudflare({'account':'test','apiToken':'secret-token'})
            for path, kind, expected in (
                    ('timeout', TimeoutError, 'Cloudflare API timed out'),
                    ('disconnect', RuntimeError, 'Cloudflare transport failed: RemoteProtocolError'),
                    ('denied', RuntimeError, 'Cloudflare HTTP 403 codes=[10000]')):
                with self.subTest(path=path), self.assertRaises(kind) as failure:
                    client.call(path)
                self.assertEqual(str(failure.exception), expected)

    def test_default_probe_checks_edge_bytes_without_a_fixed_ssh_host(self):
        files={path:path.encode() for path in ('/index.html','/site-manifest.json','/runtime-manifest.json','/app-shell-sw.js','/edge-release.json')}
        config={'edgeProbeHost':'preview.example','publicHost':'play.example','originAddresses':['192.0.2.1']}
        def curl(command,**kwargs):
            self.assertIn('play.example:443:203.0.113.10',command)
            path=sync.urllib.parse.urlsplit(command[-1]).path
            return types.SimpleNamespace(returncode=0,stdout=files[path])
        with patch.object(sync.socket,'gethostbyname',return_value='203.0.113.10'),patch.object(sync.subprocess,'run',side_effect=curl):
            result=sync.verify_edge(config,files,{})
        self.assertEqual(result,{'verifiedFiles':5,'edgeAddress':'203.0.113.10','verifiedResourceRoutes':0})

    def test_independent_th075_resources_require_import_while_fonts_and_languages_remain_downloadable(self):
        with tempfile.TemporaryDirectory() as folder:
            source = pathlib.Path(folder)
            descriptor = {'runtimeRequirement': {'dataFile': 'index', 'th075Resources': 1}, 'files': {
                'index': {'source': 'games/th075/resources/index.json', 'target': '/th075.resources.json'},
                'texture': {'source': 'games/th075/resources/texture.z'},
                'catalog': {'source': 'games/th075/resources/catalog.bin'},
                'font': {'source': 'assets/fonts/ume.ttc', 'target': '/msgothic.ttc'},
                'unicode': {'source': 'shared/unifont.otf', 'target': '/unifont.otf'},
                'language': {'source': 'games/th075/language/en.zip'}},
                'components': {'resources': {'type': 'resource', 'files': ['texture', 'catalog']},
                               'language': {'type': 'language', 'files': ['language']}}}
            (source / 'th075.package.json').write_text(json.dumps(descriptor))
            manifest = {'shared': {'resourceMode': 'external'}, 'games': {'th075': {
                'gameData': {'path': 'th075.resources.json'}, 'package': {'descriptor': 'th075.package.json'}}}}
            files = {'/' + row['source']: b'content' for row in descriptor['files'].values()}
            files.update({path: json.dumps(manifest).encode() for path in ('/site-manifest.json', '/host-manifest.json')})
            blocked = sync.prepare_import_only_files(files, source)
            self.assertEqual(blocked, {'/games/th075/resources/index.json', '/games/th075/resources/texture.z',
                                       '/games/th075/resources/catalog.bin'})
            self.assertTrue(blocked.isdisjoint(files))
            self.assertTrue({'/assets/fonts/ume.ttc', '/shared/unifont.otf', '/games/th075/language/en.zip'} <= files.keys())

    def test_import_only_preserves_support_downloads_and_blocks_declared_originals(self):
        with tempfile.TemporaryDirectory() as folder:
            source = pathlib.Path(folder)
            descriptor = {'runtimeRequirement':{'dataFile':'original'}, 'files':{
                'original':{'source':'games/example/game.dat','target':'/game.dat',
                            'parts':[{'source':'games/example/objects/game-part.bin'}]},
                'song':{'source':'games/example/music/opening.ogg'},
                'disk':{'source':'games/example/disk.img'},
                'font':{'source':'assets/fonts/ume-current.ttc','target':'/msgothic.ttc'},
                'unicode':{'source':'shared/unifont.otf','target':'/unifont.otf'},
            }, 'components':{'ogg':{'type':'ogg','files':['song']},'disks':{'type':'pc98-disk','entries':[{'file':'disk'}]}}}
            (source/'example.package.json').write_text(json.dumps(descriptor))
            manifest = {'shared':{'resourceMode':'external','gameDataFallback':{'url':'https://example.org'}},'games':{
                'example':{'gameData':{'path':'game.dat','source':'private.dat'},'package':{'descriptor':'example.package.json'},
                'music':{'ogg':{'base':'games/example/music/','files':['opening.ogg']},'midi':{'files':['opening.mid'],'sizes':[4]}},
                'languages':[{'pack':{'url':'games/example/lang.zip'}}]}}}
            files = {'/site-manifest.json':json.dumps(manifest).encode(),'/host-manifest.json':json.dumps(manifest).encode(),
                     '/games/example/game.dat':b'data','/games/example/objects/game-part.bin':b'part',
                     '/games/example/music/opening.ogg':b'music',
                     '/games/example/disk.img':b'disk','/assets/fonts/ume-current.ttc':b'font','/games/example/lang.zip':b'language'}
            blocked = sync.prepare_import_only_files(files,source)
            self.assertEqual(blocked,{'/games/example/game.dat','/games/example/objects/game-part.bin',
                                      '/games/example/music/opening.ogg','/games/example/disk.img'})
            self.assertTrue(blocked.isdisjoint(files))
            for path in ('/site-manifest.json','/host-manifest.json'):
                output = json.loads(files[path])
                self.assertEqual(output['shared'],{'resourceMode':'hosted','gameDataImportOnly':True,
                    'vanillaFont':'assets/fonts/ume-current.ttc','unicodeFont':'shared/unifont.otf'})
                game = output['games']['example']
                self.assertNotIn('source',game['gameData']);self.assertNotIn('ogg',game['music'])
                self.assertEqual(game['music']['midi'],{'files':[],'sizes':[],'supported':False})
                self.assertEqual(game['languages'],manifest['games']['example']['languages'])
            self.assertEqual(files['/assets/fonts/ume-current.ttc'],b'font')
            self.assertEqual(files['/games/example/lang.zip'],b'language')

    def test_import_only_requires_fonts_and_confines_descriptor_reads(self):
        with tempfile.TemporaryDirectory() as folder:
            source=pathlib.Path(folder)
            manifest={'shared':{},'games':{}}
            files={path:json.dumps(manifest).encode() for path in ('/site-manifest.json','/host-manifest.json')}
            with self.assertRaisesRegex(ValueError,'shared font'):
                sync.prepare_import_only_files(files,source)
            outside=source/'outside.json';outside.write_text('{}')
            release=source/'release';release.mkdir()
            manifest['games']={'example':{'gameData':{'path':'game.dat'},'package':{'descriptor':'../outside.json'}}}
            files={path:json.dumps(manifest).encode() for path in files}
            with self.assertRaisesRegex(ValueError,'escapes release'):
                sync.prepare_import_only_files(files,release)

    def test_pc98_originals_remain_downloadable_while_later_games_stay_blocked(self):
        with tempfile.TemporaryDirectory() as folder:
            source=pathlib.Path(folder)
            manifest={'shared':{'vanillaFont':'shared/font.ttc','unicodeFont':'shared/font.otf'},'games':{}}
            files={}
            for game in ['th01','th02','th03','th04','th05','th06']:
                root='games/'+game+'/'
                descriptor={'runtimeRequirement':{'dataFile':'data'},'files':{
                    'data':{'source':root+'game.data','target':'/game.data'},
                    'music':{'source':root+'song.ogg'},'disk':{'source':root+'disk.gz'}},
                    'components':{'ogg':{'type':'ogg','files':['music']},'disk':{'type':'pc98-disk','files':['disk']}}}
                name=game+'.package.json';(source/name).write_text(json.dumps(descriptor))
                manifest['games'][game]={'gameData':{'path':'game.data','source':root+'game.data'},
                    'package':{'descriptor':name},'music':{'ogg':{'base':root,'files':['song.ogg']},'midi':{'supported':True}}}
                for file in descriptor['files'].values():files['/'+file['source']]=b'fixture'
            for name in ['/site-manifest.json','/host-manifest.json']:files[name]=json.dumps(manifest).encode()
            blocked=sync.prepare_import_only_files(files,source)
            self.assertEqual(blocked,{'/games/th06/game.data','/games/th06/song.ogg','/games/th06/disk.gz'})
            for name in ['/site-manifest.json','/host-manifest.json']:
                output=json.loads(files[name])
                for game in ['th01','th02','th03','th04','th05']:
                    self.assertFalse(output['games'][game]['gameDataImportOnly'])
                    self.assertEqual(output['games'][game]['gameData'],manifest['games'][game]['gameData'])
                    self.assertEqual(output['games'][game]['music'],manifest['games'][game]['music'])
                    self.assertTrue(all('/games/'+game+'/'+path in files for path in ['game.data','song.ogg','disk.gz']))
                self.assertTrue(output['games']['th06']['gameDataImportOnly'])

    def test_resource_route_rejects_domestic_sources_and_wrong_identity(self):
        path = '/games/th09/language/lang.zip?v=abc'
        asset = {'bytes': 123, 'sha256': 'abc'}
        preview = 'preview.example.invalid'
        payload = dict(schema='eagler-touhou/resource-routes/1',
                       path='/games/th09/language/lang.zip', **asset,
                       sources=['https://' + preview + path])
        sync.verify_resource_route(payload, path, asset, preview)
        for change in ({'sources': ['https://mirror.example.invalid' + path]},
                       {'sources': ['https://alternate.example.invalid/games/th09/language/lang.zip']},
                       {'sha256': 'wrong'}, {'bytes': 1}):
            with self.assertRaisesRegex(RuntimeError, 'route mismatch'):
                sync.verify_resource_route(payload | change, path, asset, preview)

    def release(self, root):
        source = root / 'release'
        source.mkdir()
        for name in ('index.html', 'site-manifest.json', 'host-manifest.json', 'runtime-manifest.json',
                     'release-catalog.json', 'deployment.json', 'release-manifest.json'):
            (source / name).write_text('{}')
        for name in ('site-manifest.json', 'host-manifest.json'):
            (source / name).write_text(json.dumps({'shared':{'resourceMode':'hosted',
                'vanillaFont':'shared/msgothic.ttc','unicodeFont':'shared/unifont.otf'},'games':{}}))
        (source/'runtime-manifest.json').write_text(json.dumps({'groups':[],'protocol':'fixture'}))
        (source / 'assets').mkdir()
        (source / 'assets/app.js').write_text('export default 1')
        tools = root / 'tools'
        tools.mkdir()
        (tools / 'worker.mjs').write_text('export default {}')
        return source, tools

    def test_authority_identity_tracks_manifest_and_package_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            source, tools = self.release(pathlib.Path(folder))
            first = sync.fingerprint(source, tools)
            (source / 'th09.package.json').write_text('{"revision":"new"}')
            self.assertNotEqual(first, sync.fingerprint(source, tools))
            second = sync.fingerprint(source, tools)
            (source / 'site-manifest.json').write_text('{"game":"new"}')
            self.assertNotEqual(second, sync.fingerprint(source, tools))

    def test_shell_excludes_game_payloads_and_credentials(self):
        with tempfile.TemporaryDirectory() as folder:
            source, _ = self.release(pathlib.Path(folder))
            for directory in ['games', 'shared', 'runtime', 'packages', '_sync', '.private']:
                (source / directory).mkdir()
                (source / directory / 'data.bin').write_bytes(b'private')
            (source / '.env').write_text('secret')
            files = sync.static_files(source)
            self.assertIn('/assets/app.js', files)
            self.assertFalse(any(p.endswith('data.bin') or p.endswith('.env') for p in files))

    @unittest.skipIf(sys.platform == 'win32', 'Symlink creation requires a Windows privilege; exercised on Linux')
    def test_shell_rejects_file_symlink_outside_release(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            source, _ = self.release(root)
            (root / 'secret').write_text('secret')
            (source / 'leak').symlink_to(root / 'secret')
            with self.assertRaisesRegex(ValueError, 'escapes'):
                sync.static_files(source)

    def test_resource_download_uses_the_public_probe_user_agent_and_verifies_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            response = io.BytesIO(b'data')
            response.status = 200
            response.headers = {'Content-Length': '4'}
            with patch.object(sync.OPENER, 'open', return_value=response) as request:
                result = sync.download_resource(root, 'games/example/game.data',
                    {'bytes': 4, 'sha256': sync.digest(b'data')},
                    ['https://resources.example.test'], root / 'download')
            self.assertEqual(result.read_bytes(), b'data')
            self.assertEqual(request.call_args.args[0].get_header('User-agent'), 'curl/8.14.1')

    def test_resource_rejects_same_size_wrong_hash(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            file = root / 'data'
            file.write_bytes(b'bad')
            self.assertFalse(sync.verify_file(file, {'bytes': 3, 'sha256': sync.digest(b'yes')}))

    def test_declared_local_resource_is_verified_before_use(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            (root / 'retained').mkdir()
            file = root / 'retained/game.data'
            file.write_bytes(b'game')
            entry = dict(bytes=4, sha256=sync.digest(b'game'))
            source = root / 'source'
            source.mkdir()
            actual = sync.download_resource(source, 'games/th075/game.data', entry, [], root / 'tmp',
                        [dict(prefix='games/th075/', directory=str(file.parent))])
            self.assertEqual(actual, file)
            entry['sha256'] = sync.digest(b'nope')
            with self.assertRaisesRegex(RuntimeError, 'No verified source'):
                sync.download_resource(source, 'games/th075/game.data', entry, [], root / 'tmp',
                        [dict(prefix='games/th075/', directory=str(file.parent))])

    def test_unchanged_release_repairs_objects_without_uploading_the_worker(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            source, _ = self.release(root)
            identity = sync.fingerprint(source, pathlib.Path(sync.__file__).resolve().parent)
            versions = [{'version_id': 'verified-version', 'percentage': 100}]
            catalog = {'/games/example/lang.zip': {'bytes': 4, 'sha256': sync.digest(b'lang'), 'key': 'sha256/test'}}
            (root / 'published.json').write_text(json.dumps(dict(fingerprint=identity, versions=versions,
                r2Catalog=catalog, publishedAt=100)))
            with patch.object(sync, 'Cloudflare') as api, patch.object(sync, 'sync_objects') as objects, \
                 patch.object(sync, 'upload_assets') as upload, patch('builtins.print'):
                api.return_value.call.return_value = {'deployments': [{'versions': versions}]}
                objects.return_value = {'uploadedObjects': 1, 'uploadedBytes': 4, 'storageBytes': 4}
                sync.sync(dict(source=str(source), stateDirectory=str(root), account='account', worker='worker'))
            api.return_value.call.assert_called_once_with('accounts/account/workers/scripts/worker/deployments')
            self.assertEqual(objects.call_args.args[2], catalog)
            upload.assert_not_called()
            result = json.loads((root / 'published.json').read_text())
            self.assertEqual(result['publishedAt'], 100)
            self.assertEqual(result['repairedObjects'], 1)

    def test_deleted_objects_are_restored_and_unchanged_objects_do_not_read_source_bytes(self):
        import base64, hashlib
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            data = root / 'games/example/lang.zip'
            data.parent.mkdir(parents=True)
            data.write_bytes(b'lang')
            sha = sync.digest(b'lang')
            entry = dict(bytes=4, sha256=sha, key='sha256/' + sha, contentType='application/zip')
            catalog = {'/games/example/lang.zip': entry}
            stored = {entry['key']: b'lang'}
            uploads = []
            class Storage:
                def get_paginator(self, operation):
                    assert operation == 'list_objects_v2'
                    return types.SimpleNamespace(paginate=lambda **_: [dict(Contents=[
                        dict(Key=key, Size=len(value)) for key, value in stored.items()])])
                def put_object(self, **kwargs):
                    body = kwargs['Body'].read()
                    assert len(body) == kwargs['ContentLength']
                    assert base64.b64encode(hashlib.md5(body).digest()).decode() == kwargs['ContentMD5']
                    assert kwargs['Metadata']['sha256'] == sync.digest(body)
                    stored[kwargs['Key']] = body
                    uploads.append(kwargs['Key'])
                    return {'ETag': '"' + hashlib.md5(body).hexdigest() + '"'}
                def head_object(self, **kwargs):
                    body = stored[kwargs['Key']]
                    return {'ContentLength': len(body), 'Metadata': {'sha256': sync.digest(body)}}
            modules = {'boto3': types.SimpleNamespace(client=lambda *args, **kwargs: Storage()),
                       'botocore.config': types.SimpleNamespace(Config=lambda **kwargs: None)}
            config = dict(account='account', accessKeyId='fixture', secretAccessKey='fixture', bucket='bucket',
                          maxStorageBytes=100, resourceOrigins=[])
            with patch.dict(sys.modules, modules), patch('builtins.print'):
                with patch.object(sync, 'download_resource', side_effect=AssertionError('unchanged bytes read')):
                    self.assertEqual(sync.sync_objects(config, root, catalog, root)['uploadedObjects'], 0)
                del stored[entry['key']]
                self.assertEqual(sync.sync_objects(config, root, catalog, root)['uploadedObjects'], 1)
                self.assertEqual(stored[entry['key']], b'lang')
                self.assertEqual(uploads, [entry['key']])

    def test_runtime_stylesheet_catalog_uses_css_mime(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            current = dict(generation='a' * 64, files=[dict(path='managed.css', bytes=3, sha256='b' * 64)])
            (root / 'runtime-manifest.json').write_text(json.dumps(dict(groups=[
                dict(root='runtime/th09/', current=current, previous=[])])))
            (root / 'site-manifest.json').write_text(json.dumps({'games':{}}))
            (root / 'th09.package.json').write_text(json.dumps({'files': {
                'font': {'source': 'assets/fonts/ume-current.ttc', 'bytes': 4, 'sha256': 'c' * 64},
                'data': {'parts': [{'source': 'games/th09/data.part', 'bytes': 5, 'sha256': 'd' * 64}]},
            }}))
            output = root / 'catalog.json'
            subprocess.run(['node', str(pathlib.Path(sync.__file__).with_name('build-resource-catalog.mjs')),
                            '--site=' + str(root), '--output=' + str(output)], check=True, capture_output=True)
            catalog = json.loads(output.read_text())
            self.assertNotIn('/assets/fonts/ume-current.ttc', catalog)
            self.assertEqual(catalog['/games/th09/data.part']['bytes'], 5)
            entry = catalog['/runtime/th09/' + 'a' * 64 + '/managed.css']
            self.assertEqual(entry['contentType'], 'text/css; charset=utf-8')

    def test_small_runtime_moves_to_static_and_large_data_stays_in_r2(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            runtime = root / 'runtime/th09/gen'
            runtime.mkdir(parents=True)
            (runtime / 'game.wasm').write_bytes(b'wasm')
            entry = dict(bytes=4, sha256=sync.digest(b'wasm'))
            catalog = {'/runtime/th09/gen/game.wasm': entry,
                       '/games/th09/th09.data': dict(bytes=100),
                       '/runtime/th09/large.bin': dict(bytes=sync.MAX_STATIC_BYTES + 1)}
            files, remaining = sync.runtime_static_files(dict(resourceOrigins=[]), root, catalog, root)
            self.assertEqual(files, {'/runtime/th09/gen/game.wasm': b'wasm'})
            self.assertEqual(set(remaining), {'/games/th09/th09.data', '/runtime/th09/large.bin'})

    def test_missing_or_corrupt_runtime_blocks_static_publication(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            runtime = root / 'runtime/th09/gen'
            runtime.mkdir(parents=True)
            entry = dict(bytes=4, sha256=sync.digest(b'good'))
            catalog = {'/runtime/th09/gen/game.wasm': entry}
            for data in [None, b'nope']:
                if data is not None:
                    (runtime / 'game.wasm').write_bytes(data)
                with self.assertRaisesRegex(RuntimeError, 'No verified source'):
                    sync.runtime_static_files(dict(resourceOrigins=[]), root, catalog, root)

    def test_failed_public_verification_rolls_back_edge_version(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            source, _ = self.release(root)
            config = dict(source=str(source), stateDirectory=str(root), worker='worker',
                          account='account', bucket='bucket', probeCommand=['test-verifier'], publicHost='public.example.invalid')
            calls = []
            old = [{'version_id': 'old', 'percentage': 100}]
            class Fake:
                def __init__(self, config): pass
                def call(self, path, method='GET', data=None, *args):
                    calls.append((path, method, data))
                    return {'deployments': [{'versions': old}]}
            def catalog(args, **kwargs):
                pathlib.Path(next(a[9:] for a in args if a.startswith('--output='))).write_text('{}')
            with patch.object(sync, 'Cloudflare', Fake), patch.object(sync, 'check_free_plan'), \
                 patch.object(sync.subprocess, 'run', side_effect=catalog), \
                 patch.object(sync, 'sync_objects', return_value={}), \
                 patch.object(sync, 'upload_assets', return_value='jwt'), \
                 patch.object(sync, 'verify_edge', side_effect=RuntimeError('verification failed')):
                with self.assertRaisesRegex(RuntimeError, 'verification failed'):
                    sync.sync(config)
            self.assertEqual(calls[-1][1:], ('POST', {'strategy': 'percentage', 'versions': old}))
            self.assertFalse((root / 'published.json').exists())

    def test_unexpected_active_version_is_republished_and_rollback_uses_the_verified_version(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            source, _ = self.release(root)
            config = dict(source=str(source), stateDirectory=str(root), worker='worker', account='account',
                          bucket='bucket', publicHost='public.example.invalid')
            old = [{'version_id': 'verified', 'percentage': 100}]
            drift = [{'version_id': 'broken-cors', 'percentage': 100}]
            previous = dict(fingerprint=sync.fingerprint(source, pathlib.Path(sync.__file__).resolve().parent),
                            versions=old, r2Catalog={})
            (root / 'published.json').write_text(json.dumps(previous))
            calls = []
            class Fake:
                def __init__(self, config): pass
                def call(self, path, method='GET', data=None, *args):
                    calls.append((path, method, data))
                    return {'deployments': [{'versions': drift}]}
            def catalog(args, **kwargs):
                pathlib.Path(next(a[9:] for a in args if a.startswith('--output='))).write_text('{}')
            with patch.object(sync, 'Cloudflare', Fake), patch.object(sync, 'check_free_plan'), \
                 patch.object(sync.subprocess, 'run', side_effect=catalog), \
                 patch.object(sync, 'sync_objects', return_value={}), patch.object(sync, 'upload_assets', return_value='jwt'), \
                 patch.object(sync, 'verify_edge', side_effect=RuntimeError('verification failed')):
                with self.assertRaisesRegex(RuntimeError, 'verification failed'):
                    sync.sync(config)
            self.assertTrue(any(method == 'PUT' for _, method, _ in calls))
            self.assertEqual(calls[-1][1:], ('POST', {'strategy': 'percentage', 'versions': old}))
            self.assertEqual(json.loads((root / 'published.json').read_text()), previous)

    def test_file_backed_bucket_stream_preserves_hash_and_content(self):
        import base64, hashlib
        from email.parser import BytesParser
        from email.policy import default
        with tempfile.TemporaryDirectory() as folder:
            root=pathlib.Path(folder)
            payloads={('/asset'+str(n)+'.wasm'):bytes(range(251))*(n+1000)+b'x'*n for n in range(3)}
            files={}
            for path,data in payloads.items():
                local=root/path.lstrip('/');local.write_bytes(data);files[path]=local
            class Fake:
                account='account'
                def call(self,path,method,data,content_type=None,token=None,content_length=None):
                    if path.endswith('/assets-upload-session'):
                        expected={p:{'hash':hashlib.sha256(base64.b64encode(b)+b'.wasm').hexdigest()[:32],'size':len(b)} for p,b in payloads.items()}
                        self.expected={v['hash']:payloads[p] for p,v in expected.items()}
                        assert data['manifest']==expected
                        return {'jwt':'session','buckets':[list(self.expected)]}
                    assert token=='session'
                    body=b''.join(data)
                    assert len(body)==content_length
                    message=BytesParser(policy=default).parsebytes(('Content-Type: '+content_type+'\r\n\r\n').encode()+body)
                    actual={part.get_param('name',header='content-disposition'):base64.b64decode(part.get_payload(decode=True)) for part in message.iter_parts()}
                    assert actual==self.expected
                    return {'jwt':'complete'}
            self.assertEqual(sync.upload_assets(Fake(),'worker',files),'complete')

    def test_unchanged_assets_use_completion_without_upload(self):
        class Fake:
            account = 'account'
            def call(self, path, method, data):
                self.path = path
                return {'jwt': 'complete', 'buckets': []}
        cf = Fake()
        self.assertEqual(sync.upload_assets(cf, 'worker', {'/index.html': b'html'}), 'complete')
        self.assertEqual(cf.path, 'worker/assets-upload-session')

    def test_missing_resource_prevents_worker_publication(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            source, _ = self.release(root)
            config = dict(source=str(source), stateDirectory=str(root), worker='worker', account='account',
                          probeCommand=['test-verifier'], publicHost='public.example.invalid')
            calls = []
            class Fake:
                def __init__(self, config): pass
                def call(self, path, method='GET', *args):
                    calls.append(method)
                    return {'deployments': [{'versions': [{'version_id': 'old', 'percentage': 100}]}]}
            def catalog(args, **kwargs):
                pathlib.Path(next(a[9:] for a in args if a.startswith('--output='))).write_text('{}')
            with patch.object(sync, 'Cloudflare', Fake), patch.object(sync, 'check_free_plan'), \
                 patch.object(sync.subprocess, 'run', side_effect=catalog), \
                 patch.object(sync, 'sync_objects', side_effect=RuntimeError('missing source')):
                with self.assertRaisesRegex(RuntimeError, 'missing source'):
                    sync.sync(config)
            self.assertNotIn('PUT', calls)
            self.assertFalse((root / 'published.json').exists())


if __name__ == '__main__':
    unittest.main()
