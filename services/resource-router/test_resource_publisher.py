import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('publication', Path(__file__).with_name('resource_publisher.py'))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.root = Path(self.work.name)
        self.file = self.root / 'games/th07/th07.data'
        self.file.parent.mkdir(parents=True)
        self.file.write_bytes(b'game')
        self.entry = dict(bytes=4, sha256=p.hashlib.sha256(b'game').hexdigest(), original=True)
        self.authority = dict(schema=p.SCHEMA, releaseId='release-1', files={'/games/th07/th07.data': self.entry})
        self.authority['catalogId'] = p.identity(self.authority['files'])
        self.catalog = self.root / 'catalog.json'
        p.atomic(self.catalog, self.authority)
        self.server = self.root / 'nginx.conf'
        self.server.write_text('server config')
        self.config = dict(catalog=str(self.catalog), receipt=str(self.root / 'receipt.json'),
                           output=str(self.root / 'inventory.json'), report=str(self.root / 'report.json'),
                           origin='https://node.example', origins=['https://play.example'],
                           serverConfig=[str(self.server)], roots=[{'prefix': '/', 'directory': str(self.root)}])
        response = unittest.mock.MagicMock()
        response.__enter__.return_value.status = 404
        self.real_request = p.request
        self.request = patch.object(p, 'request', return_value=response)
        self.request.start()
        self.addCleanup(self.request.stop)
        self.cors = patch.object(p, 'cors')
        self.cors.start()
        self.addCleanup(self.cors.stop)

    def test_unchanged_resources_rotate_http_checks_without_rehashing_on_frontend_release(self):
        with patch.object(p, 'check_http') as probe:
            self.assertEqual(p.node(self.config)['checked'], 1)
            probe.assert_called_once()
        self.authority['releaseId'] = 'release-2'
        p.atomic(self.catalog, self.authority)
        with patch.object(p, 'check_http') as probe, patch.object(p.hashlib, 'file_digest', side_effect=AssertionError('rehash')):
            self.assertEqual(p.node(self.config)['checked'], 1)
            probe.assert_called_once()

    def test_warm_node_detects_public_failure_without_local_configuration_changes(self):
        with patch.object(p, 'check_http'):
            p.node(self.config)
        with patch.object(p, 'check_http', side_effect=ValueError('Missing CORS')), \
             patch.object(p.hashlib, 'file_digest', side_effect=AssertionError('rehash')):
            with self.assertRaises(RuntimeError):
                p.node(self.config)
        self.assertIn('/games/th07/th07.data', p.read(self.config['report'])['errors'])

    def test_periodic_checks_are_bounded_and_revisit_the_oldest_paths(self):
        proofs = {str(n): {'checkedAt': n} for n in range(7)}
        self.assertEqual(p.scheduled_checks(proofs, list(proofs), {}), {'0', '1'})
        proofs['0']['checkedAt'] = proofs['1']['checkedAt'] = 10
        self.assertEqual(p.scheduled_checks(proofs, list(proofs), {}), {'2', '3'})
        proofs['4']['deferred'] = 'timeout'
        proofs['6']['error'] = 'CORS'
        self.assertEqual(p.scheduled_checks(proofs, list(proofs), {}), {'2', '6'})
        self.assertEqual(p.scheduled_checks(proofs, list(proofs), {'httpChecksPerRun': 1}), {'2'})
        for limit in (0, 17, True):
            with self.assertRaises(ValueError):
                p.scheduled_checks(proofs, list(proofs), {'httpChecksPerRun': limit})

    def test_public_path_failure_cannot_publish_inventory(self):
        p.atomic(self.config['output'], {'old': 'good'})
        with patch.object(p, 'check_http', side_effect=ValueError('404')):
            with self.assertRaises(RuntimeError):
                p.node(self.config)
        self.assertEqual(p.read(self.config['output']), {'old': 'good'})
        self.assertIn('/games/th07/th07.data', p.read(self.config['report'])['errors'])

    def test_server_configuration_change_invalidates_http_proof(self):
        with patch.object(p, 'check_http'):
            p.node(self.config)
        self.server.write_text('changed CORS')
        with patch.object(p, 'check_http', side_effect=ValueError('Missing CORS')):
            with self.assertRaises(RuntimeError):
                p.node(self.config)

    def test_content_change_cannot_reuse_proof(self):
        with patch.object(p, 'check_http'):
            p.node(self.config)
        self.file.write_bytes(b'evil')
        with self.assertRaises(RuntimeError):
            p.node(self.config)

    def test_import_policy_excludes_data_but_keeps_support_files(self):
        self.config['supportOnly'] = True
        support = self.root / 'games/th07/language/en.zip'
        support.parent.mkdir()
        support.write_bytes(b'lang')
        self.authority['files']['/games/th07/language/en.zip'] = dict(bytes=4, sha256=p.hashlib.sha256(b'lang').hexdigest(), original=False)
        self.authority['catalogId'] = p.identity(self.authority['files'])
        p.atomic(self.catalog, self.authority)
        with patch.object(p, 'check_http'):
            p.node(self.config)
        self.assertEqual(list(p.read(self.config['output'])), ['/games/th07/language/en.zip'])

    def test_added_file_is_automatically_included(self):
        with patch.object(p, 'check_http'):
            p.node(self.config)
        other = self.root / 'games/th07/extra.ogg'
        other.write_bytes(b'game')
        self.authority['files']['/games/th07/extra.ogg'] = self.entry
        self.authority['catalogId'] = p.identity(self.authority['files'])
        p.atomic(self.catalog, self.authority)
        with patch.object(p, 'check_http') as probe:
            self.assertEqual(p.node(self.config)['checked'], 2)
            self.assertEqual(probe.call_count, 2)
        self.assertEqual(len(p.read(self.config['output'])), 2)

    def test_authority_uses_active_packages_and_does_not_read_resource_bytes(self):
        p.atomic(self.root / 'release-manifest.json', {'releaseId': 'release-1'})
        p.atomic(self.root / 'deployment.json', {'files': []})
        p.atomic(self.root / 'site-manifest.json', {'games': {'th07': {'package': {'descriptor': 'th07.package.json'}}}})
        p.atomic(self.root / 'th07.package.json', {'runtimeRequirement': {'dataFile': 'game-data'}, 'components': {},
                 'files': {'game-data': {**self.entry, 'source': 'games/th07/th07.data'}}})
        (self.root / 'stale.package.json').write_text('invalid stale metadata')
        self.file.unlink()
        output = self.root / 'authority.json'
        p.catalog({'source': str(self.root), 'output': str(output)})
        self.assertEqual(p.read(output)['files'], self.authority['files'])

    def active_site(self, root, source, requirement=None, components=None):
        p.atomic(root / 'release-manifest.json', {'releaseId': root.name})
        p.atomic(root / 'deployment.json', {'files': []})
        p.atomic(root / 'site-manifest.json', {'games': {'th075': {'package': {'descriptor': 'current.package.json'}}}})
        p.atomic(root / 'current.package.json', {'runtimeRequirement': requirement or {'dataFile': 'game-data'},
                 'components': components or {}, 'files': {
                     'game-data': {**self.entry, 'source': source},
                     'image': {**self.entry, 'source': 'games/th075/resources/image.z'},
                     'font': {**self.entry, 'source': 'shared/font.otf'}}})

    def test_active_test_and_production_resources_share_one_authority(self):
        production, candidate = self.root / 'production', self.root / 'test'
        self.active_site(candidate, 'games/th075/resources/new.json',
                         {'dataFile': 'game-data', 'th075Resources': 1},
                         {'resources': {'type': 'resource', 'files': ['image']}})
        self.active_site(production, 'games/th075/old.data', {'dataFile': 'game-data', 'th075Resources': 1},
                         {'resources': {'type': 'resource', 'files': ['image']}})
        config = {'source': str(production), 'additionalSources': [str(candidate)], 'output': str(self.catalog)}
        p.catalog(config)
        result = p.read(self.catalog)
        self.assertEqual(result['releaseId'], 'production')
        self.assertIn('/games/th075/old.data', result['files'])
        self.assertIn('/games/th075/resources/new.json', result['files'])
        self.assertTrue(result['files']['/games/th075/resources/image.z']['original'])
        self.assertFalse(result['files']['/shared/font.otf']['original'])
        before = self.catalog.read_bytes()
        descriptor = p.read(candidate / 'current.package.json')
        descriptor['files']['font']['sha256'] = 'a' * 64
        p.atomic(candidate / 'current.package.json', descriptor)
        with self.assertRaisesRegex(ValueError, 'Conflicting active resource'):
            p.catalog(config)
        self.assertEqual(self.catalog.read_bytes(), before)

    def test_route_publication_refreshes_active_catalog_before_reading_node_reports(self):
        config = {'source': str(self.root), 'output': str(self.catalog), 'lock': str(self.root / 'catalog.lock')}
        filename = self.root / 'authority-config.json'; p.atomic(filename, config)
        with patch.object(p, 'catalog') as refresh:
            with self.assertRaises(RuntimeError):
                p.routes({'catalogConfig': str(filename), 'catalog': str(self.catalog), 'nodes': [],
                          'report': str(self.root / 'routes-report.json'), 'origins': ['https://play.example']})
            refresh.assert_called_once_with(config)

    def test_every_declared_original_archive_has_the_original_resource_policy(self):
        p.atomic(self.root / 'release-manifest.json', {'releaseId': 'release-1'})
        p.atomic(self.root / 'deployment.json', {'files': []})
        p.atomic(self.root / 'site-manifest.json', {'games': {'th06': {'package': {'descriptor': 'th06.package.json'}}}})
        files = {key: dict(source='games/th06/' + key + '.dat', bytes=4, sha256=self.entry['sha256']) for key in ('primary', 'stage')}
        files['font'] = dict(source='shared/unifont.otf', bytes=4, sha256=self.entry['sha256'])
        p.atomic(self.root / 'th06.package.json', dict(runtimeRequirement=dict(dataFile='primary', dataFiles=['primary', 'stage']), files=files, components={}))
        output = self.root / 'authority.json'
        p.catalog(dict(source=str(self.root), output=str(output)))
        result = p.read(output)['files']
        self.assertTrue(result['/games/th06/primary.dat']['original'])
        self.assertTrue(result['/games/th06/stage.dat']['original'])
        self.assertFalse(result['/shared/unifont.otf']['original'])

    def test_chunked_game_and_language_packages_share_the_authority_catalog(self):
        p.atomic(self.root / 'release-manifest.json', {'releaseId': 'release-1'})
        p.atomic(self.root / 'deployment.json', {'files': []})
        language = 'games/th128/languages/9d39f22da6c2e84e/language.package.json'
        data_part = 'games/th128/original/v1/objects/00/' + '0' * 64 + '.bin'
        language_part = 'objects/11/' + '1' * 64 + '.bin'
        p.atomic(self.root / 'site-manifest.json', {'games': {'th128': {
            'package': {'descriptor': 'th128.package.json'},
            'th128LanguagePacks': {'normal': {'ja': language}, 'multiplayer': language}}}})
        p.atomic(self.root / 'th128.package.json', {
            'runtimeRequirement': {'dataFile': 'game-data'}, 'components': {},
            'files': {'game-data': {**self.entry, 'source': 'games/th128/th128.dat',
                                  'parts': [{**self.entry, 'source': data_part}]}}})
        p.atomic(self.root / language, {'schema': 'eagler-touhou/th128-language/1',
            'game': 'th128', 'revision': '9d39f22da6c2e84e',
            'file': {**self.entry, 'source': 'language.zip',
                     'parts': [{**self.entry, 'source': language_part}]}})
        output = self.root / 'authority.json'
        p.catalog({'source': str(self.root), 'output': str(output)})
        files = p.read(output)['files']
        self.assertTrue(files['/' + data_part]['original'])
        self.assertFalse(files['/' + language]['original'])
        self.assertFalse(files['/games/th128/languages/9d39f22da6c2e84e/' + language_part]['original'])
        self.assertEqual(files['/' + language]['sha256'], p.hashlib.sha256((self.root / language).read_bytes()).hexdigest())
        self.assertEqual(len(files), 3, 'Only physical parts and the language manifest are routed')
        pack = p.read(self.root / language)
        published = self.root / 'published-language-inventory.json'
        p.atomic(published, {key: value for key, value in files.items() if not value['original']})
        (self.root / language).unlink()
        p.catalog({'source': str(self.root), 'output': str(output), 'th128LanguageInventory': str(published)})
        self.assertEqual(p.read(output)['files'], files, 'External metadata reuses the existing verified authority input')
        pack['revision'] = 'wrong'
        p.atomic(self.root / language, pack)
        with self.assertRaisesRegex(ValueError, 'Invalid language package'):
            p.catalog({'source': str(self.root), 'output': str(output)})
        self.assertEqual(p.read(output)['files'], files, 'Invalid metadata cannot replace the verified catalog')

    def test_route_publication_requires_a_download_node_for_each_game_resource(self):
        response = unittest.mock.MagicMock()
        response.__enter__.return_value.status = 200
        response.__enter__.return_value.read.return_value = json.dumps({
            'schema': p.SCHEMA, 'origin': self.config['origin'], 'errors': {}, 'files': {}}).encode()
        output = self.root / 'route-inventory.json'
        p.atomic(output, {'previous': 'valid'})
        config = dict(catalog=str(self.catalog), origins=self.config['origins'], report=str(self.root / 'route-report.json'),
                      nodes=[dict(origin=self.config['origin'], inventoryUrl=self.config['origin'] + '/receipt.json',
                                  state=str(self.root / 'route-state.json'), output=str(output))])
        with patch.object(p, 'request', return_value=response), self.assertRaises(RuntimeError):
            p.routes(config)
        self.assertEqual(p.read(output), {'previous': 'valid'})

    def test_failed_optional_node_is_withdrawn_while_required_node_serves_the_release(self):
        def response(value):
            result = unittest.mock.MagicMock()
            result.__enter__.return_value.status = 200
            result.__enter__.return_value.read.return_value = json.dumps(value).encode()
            return result
        best = dict(origin='https://optional.example', required=False, inventoryUrl='https://optional.example/receipt',
                    state=str(self.root / 'optional-state.json'), output=str(self.root / 'optional-inventory.json'))
        primary = dict(origin=self.config['origin'], inventoryUrl=self.config['origin'] + '/receipt',
                       state=str(self.root / 'primary-state.json'), output=str(self.root / 'primary-inventory.json'))
        entry = {key: self.entry[key] for key in ('bytes', 'sha256')}
        replies = [response(dict(schema=p.SCHEMA, origin=best['origin'], files={}, errors={'/file': 'Missing CORS'})),
                   response(dict(schema=p.SCHEMA, origin=primary['origin'], files={'/games/th07/th07.data': entry}, errors={}))]
        config = dict(catalog=str(self.catalog), origins=self.config['origins'], report=str(self.root / 'routes.json'), nodes=[best, primary])
        with patch.object(p, 'request', side_effect=replies):
            result = p.routes(config)
        self.assertEqual(p.read(best['output']), {})
        self.assertEqual(len(p.read(primary['output'])), 1)
        self.assertTrue(result[0]['error'])
        self.assertEqual(p.read(config['report'])['uncovered'], [])

    def edge_config(self):
        from contextlib import contextmanager
        import io
        from types import SimpleNamespace
        self.authority['catalogId'] = p.identity(self.authority['files'])
        p.atomic(self.catalog, self.authority)
        edge = dict(origin='https://edge.example', supportOnly=True, required=False,
                    state=str(self.root / 'edge-state.json'), output=str(self.root / 'edge-inventory.json'))
        primary = dict(origin=self.config['origin'], inventoryUrl='https://primary.example/receipt',
                       state=str(self.root / 'primary-state.json'), output=str(self.root / 'primary-inventory.json'))
        config = dict(catalog=str(self.catalog), origins=self.config['origins'], report=str(self.root / 'routes.json'),
                      nodes=[edge, primary])

        @contextmanager
        def content(*args, **kwargs):
            yield SimpleNamespace(status=200, read=io.BytesIO(b'game').read)

        def inventory(source, *args):
            return self.authority['files'], source is primary, None

        for name, fn in [('node_inventory', inventory), ('request', content)]:
            mock = patch.object(p, name, side_effect=fn)
            mock.start()
            self.addCleanup(mock.stop)
        return config, edge, primary

    def test_edge_original_games_are_explicit_and_do_not_displace_support_files(self):
        data = '/games/th03/original/hash/th03.data'
        music = '/games/th03/music/01.ogg'
        support = '/games/th07/language/en.zip'
        files = self.authority['files']
        files.update({data: self.entry, music: self.entry, '/games/th030/other.data': self.entry,
                      support: dict(self.entry, original=False)})
        config, edge, primary = self.edge_config()
        self.assertEqual(set(p.scoped_files(files, edge)), {support})
        with self.assertRaises(ValueError):
            p.scoped_files(files, dict(edge, originalGames=['../games']))
        edge['originalGames'] = ['th03']
        self.assertEqual(set(p.scoped_files(files, dict(edge, excludePrefixes=['/games/th03/music/']))),
                         {data, support})

        def outage(origin, path, *_):
            if path == data:
                raise ValueError('404')

        edge['httpChecksPerRun'] = 3
        with patch.object(p, 'check_http') as probe:
            p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {support, data, music})
            self.assertEqual({call.args[1] for call in probe.call_args_list}, {support, data, music})
            probe.side_effect = outage
            p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {support, music})
            self.assertEqual(set(p.read(primary['output'])), set(files))

    def test_regional_manifest_controls_only_original_files_and_cannot_race_publication(self):
        data, font = '/games/th04/th04.data', '/shared/font.otf'
        self.authority['files'].update({data: self.entry, font: dict(self.entry, original=False)})
        config, edge, _ = self.edge_config()
        policy = self.root / 'regional.json'
        edge['policyManifest'] = str(policy)

        def write(allowed):
            p.atomic(policy, dict(shared=dict(gameDataImportOnly=True),
                                  games=dict(th04=dict(gameDataImportOnly=not allowed),
                                             th07=dict(gameDataImportOnly=True))))

        write(True)
        with patch.object(p, 'check_http') as probe:
            p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {data, font})
            probe.side_effect = lambda *_: write(False)
            with self.assertRaisesRegex(RuntimeError, 'Regional policy changed'):
                p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {data, font})
            p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {font})
        with self.assertRaises(ValueError):
            p.scoped_files({}, dict(edge, originalGames=['th04']))
        p.atomic(policy, dict(shared=dict(gameDataImportOnly=True), games=dict(th04={})))
        with self.assertRaises(ValueError):
            p.routes(config)

    def test_regional_gap_fails_publication_even_with_complete_domestic_coverage(self):
        path, font = '/games/th07/th07.data', '/shared/font.otf'
        self.authority['files'][font] = dict(self.entry, original=False)
        config, edge, primary = self.edge_config()
        edge['policyManifest'] = str(self.root / 'regional.json')
        p.atomic(edge['policyManifest'], dict(shared=dict(gameDataImportOnly=True),
                                             games=dict(th07=dict(gameDataImportOnly=False))))

        def blocked(origin, name, *_):
            if name == path:
                raise ValueError('CORS')

        with patch.object(p, 'check_http') as probe:
            p.routes(config)
            probe.side_effect = TimeoutError('offline')
            self.assertEqual(p.routes(config)[0]['deferred'], 2)
            probe.side_effect = blocked
            with self.assertRaisesRegex(RuntimeError, 'Regional inventory incomplete'):
                p.routes(config)
            self.assertEqual(set(p.read(primary['output'])), {path, font})
            self.assertEqual(set(p.read(edge['output'])), {font})
            self.assertEqual(p.read(config['report'])['nodes'][0]['missing'], [path])
            probe.side_effect = None
            self.assertEqual(p.routes(config)[0]['missing'], 0)
            edge['excludePrefixes'] = ['/']
            with self.assertRaisesRegex(ValueError, 'no eligible resources'):
                p.routes(config)
            self.assertEqual(set(p.read(edge['output'])), {path, font})

    def test_failed_receipt_fetch_reuses_only_unchanged_verified_entries(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        edge, primary = [
            dict(origin=f'https://{name}.example', inventoryUrl=f'https://{name}.example/receipt',
                 state=str(self.root / (name + '.state')), output=str(self.root / (name + '.json')),
                 required=name == 'primary') for name in ('edge', 'primary')]
        config = dict(catalog=str(self.catalog), origins=self.config['origins'], report=str(self.root / 'routes.json'),
                      nodes=[edge, primary])

        def reply(node):
            data = json.dumps(dict(schema=p.SCHEMA, origin=node['origin'], files=self.authority['files'])).encode()
            return nullcontext(SimpleNamespace(status=200, read=lambda _: data))

        def refresh(edge_response):
            with patch.object(p, 'request', side_effect=[edge_response, reply(primary)]):
                return p.routes(config)[0]

        refresh(reply(edge))
        self.assertEqual(refresh(p.requests.ConnectTimeout('offline'))['deferred'], 1)
        self.assertEqual(len(p.read(edge['output'])), 1)
        p.atomic(edge['output'], {'/untrusted': self.entry})
        self.assertEqual(refresh(TimeoutError('offline'))['resources'], 0)
        refresh(reply(edge))
        self.assertEqual(refresh(p.requests.exceptions.SSLError('bad certificate'))['resources'], 0)
        self.assertEqual(refresh(TimeoutError('offline'))['resources'], 0)
        refresh(reply(edge))
        self.entry['sha256'] = '1' * 64
        self.authority['catalogId'] = p.identity(self.authority['files'])
        p.atomic(self.catalog, self.authority)
        self.assertEqual(refresh(ConnectionResetError('offline'))['resources'], 0)

    def test_transient_failure_never_admits_a_new_changed_or_failed_file(self):
        path, font = '/games/th07/th07.data', '/shared/font.otf'
        self.entry['original'] = False
        self.authority['files'][font] = dict(self.entry)
        config, edge, _ = self.edge_config()
        export = self.root / 'export.json'
        edge['exports'] = [str(export)]
        with patch.object(p, 'check_http') as probe:
            probe.side_effect = p.socket.gaierror('DNS')
            self.assertEqual(p.routes(config)[0]['resources'], 0)
            probe.side_effect = None
            p.routes(config)
            previous = export.read_bytes()
            for error in (p.socket.gaierror('DNS'), p.requests.ConnectionError('unreachable'), TimeoutError('timeout')):
                probe.side_effect = error
                self.assertEqual(p.routes(config)[0]['deferred'], 2)
                self.assertEqual(export.read_bytes(), previous)
                self.assertEqual(set(p.read(edge['output'])), {font, path})
            def invalid_font(origin, name, *_):
                if name == font:
                    raise ValueError('CORS')

            probe.side_effect = invalid_font
            self.assertEqual(p.routes(config)[0]['missing'], 1)
            self.assertEqual(set(p.read(export)), {path})
            probe.side_effect = TimeoutError('timeout')
            p.routes(config)
            self.assertEqual(set(p.read(export)), {path})
            self.entry['sha256'] = '1' * 64
            self.authority['catalogId'] = p.identity(self.authority['files'])
            p.atomic(self.catalog, self.authority)
            p.routes(config)
            self.assertEqual(p.read(export), {})
            probe.side_effect = None
            self.entry['sha256'] = p.hashlib.sha256(b'game').hexdigest()
            self.authority['catalogId'] = p.identity(self.authority['files'])
            p.atomic(self.catalog, self.authority)
            self.assertEqual(p.routes(config)[0]['resources'], 2)
            self.assertFalse(Path(edge['state'] + '.failed').exists())

    def test_cached_edge_faults_are_withdrawn_and_recover_without_full_downloads(self):
        self.authority['files']['/games/th07/th07.data']['original'] = False
        config, edge, primary = self.edge_config()
        with patch.object(p, 'check_http') as probe:
            p.routes(config)
            self.assertEqual(len(p.read(edge['output'])), 1)
            for failure in ('404', 'Missing CORS', 'Duplicate CORS', 'Invalid Range'):
                with patch.object(p, 'request', side_effect=AssertionError('full download repeated')):
                    probe.side_effect = ValueError(failure)
                    p.routes(config)
                    self.assertEqual(p.read(edge['output']), {})
                    self.assertEqual(len(p.read(primary['output'])), 1)
                    probe.side_effect = None
                    p.routes(config)
                    self.assertEqual(len(p.read(edge['output'])), 1)

    def test_authority_change_during_verification_aborts_publication(self):
        def change(*args):
            self.authority['releaseId'] = 'concurrent-release'
            p.atomic(self.catalog, self.authority)
        with patch.object(p, 'check_http', side_effect=change):
            with self.assertRaises(RuntimeError):
                p.node(self.config)
        self.assertFalse(Path(self.config['output']).exists())

    def test_protocol_verifier_rejects_missing_error_cors_and_bad_ranges(self):
        self.cors.stop()
        from email.message import Message
        class Response:
            def __init__(self, status, headers, body=b''):
                self.status, self.headers, self.body = status, Message(), body
                for k, v in headers.items(): self.headers[k] = v
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self, size): return self.body[:size]
        common = {'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin'}
        def replies(error_headers=common, start='bytes 0-0/4'):
            return [Response(206, {**common, 'Content-Range': start, 'Content-Length': '1',
                                  'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Accept-Ranges,ETag'}, b'g'),
                    Response(200, {**common, 'Content-Length': '4', 'Accept-Ranges': 'bytes', 'ETag': 'v1'}),
                    Response(204, {**common, 'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
                                   'Access-Control-Allow-Headers': 'Range,If-Range'}),
                    Response(416, {**error_headers, 'Content-Range': 'bytes */4'})]
        with patch.object(p, 'request', side_effect=replies()):
            p.check_http(self.config['origin'], '/games/th07/th07.data', {**self.entry, 'firstByte': b'g'}, self.config['origins'])
        for corrupt in (0, 1, None):
            responses = replies()
            for index in (0, 1):
                if index != corrupt:
                    del responses[index].headers['ETag']
                    responses[index].headers['ETag'] = '"' + self.entry['sha256'] + '"'
            with patch.object(p, 'request', side_effect=responses):
                args = (self.config['origin'], '/games/th07/th07.data', {**self.entry, 'sha256ETag': True}, self.config['origins'])
                if corrupt is None:
                    self.assertEqual(p.check_http(*args), b'g')
                else:
                    with self.assertRaisesRegex(ValueError, 'Wrong content digest'):
                        p.check_http(*args)
        for responses in (replies(error_headers={}), replies(start='bytes 1-1/4')):
            with patch.object(p, 'request', side_effect=responses), self.assertRaises(ValueError):
                p.check_http(self.config['origin'], '/games/th07/th07.data', {**self.entry, 'firstByte': b'g'}, self.config['origins'])

    def test_streamed_requests_reuse_the_connection(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        ports = []
        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'
            def do_GET(self):
                ports.append(self.client_address[1])
                self.send_response(200)
                self.send_header('Content-Length', '1')
                self.end_headers()
                self.wfile.write(b'g')
            def log_message(self, *args): pass
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            for _ in range(2):
                with self.real_request(f'http://127.0.0.1:{server.server_port}/file', 'https://play.example') as response:
                    self.assertEqual(response.read(2), b'g')
            self.assertEqual(len(set(ports)), 1)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == '__main__':
    unittest.main()
