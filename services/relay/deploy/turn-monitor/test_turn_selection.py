import datetime
import json
import subprocess
import sys
import pathlib
import runpy
import tempfile
import unittest
from unittest.mock import Mock

from turn_selection import evaluate, status


DEPLOY = pathlib.Path(__file__).resolve().parent.parent
publish = runpy.run_path(str(DEPLOY / 'export_turn_selection.py'))['publication']
apply = runpy.run_path(str(DEPLOY / 'sync_turn_selection.py'))['apply']
NODES = ['main', '1145', '218', 'turnali1']


def path(source, target, loss=0, rounds=3, **fields):
    failed = loss > 1
    row = dict(source=source, target=target, goodRounds=0 if failed else rounds,
               status=('degraded' if rounds >= 3 else 'observing') if failed else 'healthy',
               ageSeconds=30, complete=True, lossPercent=loss, sendDropped=0)
    return {**row, **fields}


def incident():
    # 2026-12-25 20:35 UTC+8, two real 3600-packet reports.
    return [path('main', '1145', 2.027778, 2), path('main', '218'), path('main', 'turnali1'),
            path('1145', 'main', 2.5, 2), path('1145', '218', 2.027778),
            path('1145', 'turnali1', 1.972222)]


def decide(rows, tls='1145', capacity=None):
    return evaluate(NODES, rows, capacity or {}, tls)


class SelectionTests(unittest.TestCase):
    @unittest.skipIf(sys.platform == 'win32', 'the selector runs on Linux with flock')
    def test_standalone_selector_writes_the_pool_and_status(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            matrix = {'updatedAt': now, 'paths': incident(),
                      'reports': [{'source': name, 'timestamp': now} for name in ('main', '1145')]}
            summary = root / 'summary.json'
            summary.write_text(json.dumps(matrix))
            state = root / 'selection.json'
            config = root / 'config.json'
            config.write_text(json.dumps({'nodes': [{'id': n} for n in NODES],
                                          'selectionState': str(state), 'summary': str(summary)}))
            script = pathlib.Path(__file__).with_name('turn_selection.py')
            subprocess.run([sys.executable, '-I', str(script), str(config)], cwd=root,
                           capture_output=True, check=True)
            self.assertEqual(json.loads(state.read_text())['suspectProbes'], ['1145'])
            report = json.loads((root / 'turn-status.json').read_text())
            self.assertEqual(len(report['nodes']), len(NODES))
            self.assertEqual(len(report['paths']), len(matrix['paths']))

    def test_correlated_probe_loss_is_not_destination_loss(self):
        state = decide(incident())
        self.assertEqual(state['suspectProbes'], ['1145'])
        self.assertEqual(state['health'], dict(zip(NODES, ['unknown', 'unknown', 'healthy', 'healthy'])))
        self.assertCountEqual(state['eligible'], NODES)
        self.assertIn(state['tlsDefault'], ['218', 'turnali1'])
        self.assertEqual(decide(incident(), 'turnali1')['tlsDefault'], 'turnali1')

    def test_probe_is_still_evaluated_and_can_recover(self):
        rows = incident()
        rows[0] = path('main', '1145', 5, 1)
        state = decide(rows)
        self.assertEqual(state['health']['1145'], 'degraded')
        self.assertNotIn('1145', state['eligible'])
        rows[0] = path('main', '1145')
        recovered = decide(rows)
        self.assertEqual(recovered['suspectProbes'], [])
        self.assertEqual(recovered['health']['218'], 'unknown')
        self.assertEqual(recovered['health']['1145'], 'healthy')

    def test_proof_requires_two_independent_fresh_controls(self):
        for replacement in [path('main', '218', ageSeconds=900), path('main', 'retired'),
                            path('main', 'turnali1'), path('main', '218', rounds=2),
                            path('main', '218', sendDropped=1)]:
            rows = incident()
            rows[1] = replacement
            self.assertEqual(decide(rows)['suspectProbes'], [])
        rows = incident()
        rows[0] = path('main', '1145', ageSeconds=999)
        self.assertEqual(decide(rows)['suspectProbes'], [])

    def test_unknown_and_tls_do_not_affect_membership(self):
        rows = [path('main', '1145', 1.5, 2), path('main', '218', rounds=2)]
        for tls in NODES:
            state = decide(rows, tls)
            self.assertEqual(state['health'], dict.fromkeys(NODES, 'unknown'))
            self.assertCountEqual(state['eligible'], NODES)

    def test_single_source_with_control_and_confirmed_outages(self):
        bad = path('main', '1145', 15.777778, 1)
        self.assertEqual(decide([bad, path('main', 'retired')])['health']['1145'], 'unknown')
        state = decide([bad, path('main', '218', rounds=1)])
        self.assertNotIn('1145', state['eligible'])
        self.assertNotEqual(state['tlsDefault'], '1145')
        self.assertEqual(decide([path('main', '1145', 2), path('main', '218')])['health']['1145'], 'degraded')
        rows = [path('main', '218', 2), path('1145', '218', 2, 1)]
        self.assertEqual(decide(rows)['health']['218'], 'degraded')

    def test_capacity_has_no_exemptions(self):
        state = decide(incident(), capacity={n: {'overloaded': True} for n in NODES})
        self.assertEqual(state['health'], dict.fromkeys(NODES, 'saturated'))
        self.assertEqual(state['eligible'], [])
        self.assertIsNone(state['tlsDefault'])


class PublicationTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = pathlib.Path(directory.name)
        self.nodes = {key: dict(id=key, region='Test', urls=[f'turn:192.0.2.{i}:3478'],
                                target=f'192.0.2.{i}:3478', secret='private-' + key)
                      for i, key in enumerate(NODES, 1)}
        self.config = dict(nodes=list(self.nodes.values()))
        self.active = root / 'active.json'
        self.bridge = root / 'nginx.conf'
        self.initial = b'        proxy_pass 192.0.2.1:3478;\n'
        self.bridge.write_bytes(self.initial)
        self.sync = dict(nodes=self.nodes, activeConfig=self.active, stateFile=root / 'state.json',
                         tlsUrl='turns:bridge.example:443', tlsBridge=dict(config=self.bridge, unit='test'),
                         backupFile=root / 'retired.json')
        self.run = Mock()

    def export(self, state, now=100):
        return publish(self.config, dict(state, evaluatedAt=now))

    def test_private_sync_and_withdrawal(self):
        selected = decide(incident(), 'turnali1', {'main': {'overloaded': True}})
        value = self.export(selected)
        apply(value, self.sync, self.run, lambda: 100)
        pool = json.loads(self.active.read_text())['nodes']
        self.assertCountEqual([n['sharedSecret'] for n in pool], ['private-' + k for k in NODES[1:]])
        self.assertEqual([n['sharedSecret'] for n in pool if len(n['urls']) == 2], ['private-turnali1'])
        self.assertIn('192.0.2.4', self.bridge.read_text())
        none = decide([], capacity={k: dict(overloaded=True) for k in NODES})
        apply(self.export(none, 101), self.sync, self.run, lambda: 101)
        self.assertEqual(json.loads(self.active.read_text()), {'nodes': []})
        self.run.assert_called_once()
        with self.assertRaises(ValueError):
            apply(value, self.sync, self.run, lambda: 102)
        self.assertEqual(json.loads(self.active.read_text()), {'nodes': []})

    def test_invalid_pool_and_tls_rollback(self):
        good = self.export(decide(incident()))
        for value in [dict(good, evaluatedAt=-100), dict(good, tlsDefault='retired'),
                      dict(good, nodes=[good['nodes'][0]] * 2),
                      dict(good, nodes=[dict(good['nodes'][0], urls=['turn:foreign:3478'])])]:
            with self.assertRaises(ValueError):
                apply(value, self.sync, self.run, lambda: 100)
        self.run.assert_not_called()
        self.run.side_effect = [RuntimeError(), None]
        with self.assertRaises(RuntimeError):
            apply(good, self.sync, self.run, lambda: 100)
        self.assertEqual(self.bridge.read_bytes(), self.initial)
        self.assertFalse(self.active.exists())

    def test_status_includes_raw_observations_without_private_data(self):
        stamp = '2026-12-25T12:35:00+00:00'
        rows = incident() + [path('main', 'retired')]
        rows[0].update(evidence='/private/sample', sent=3600, received=3527, lost=73)
        matrix = dict(updatedAt=stamp, paths=rows,
                      reports=[dict(source=s, timestamp=stamp) for s in ['1145', 'main']])
        result = status(self.nodes, matrix, dict(decide(rows), capacity={}, evaluatedAt=100))
        self.assertEqual(result['nodes'][1]['probe'], 'suspect')
        self.assertEqual(result['nodes'][1]['label'], 'Test 192')
        self.assertEqual(len(result['paths']), 6)
        self.assertEqual(result['paths'][0]['lost'], 73)
        self.assertEqual(result['paths'][0]['sampledAt'], stamp)
        for private in ['private', '192.0.2.', 'tlsDefault', 'retired', 'evidence']:
            self.assertNotIn(private, json.dumps(result))
