import unittest
import importlib.util
import json
import pathlib
import runpy
import tempfile
import datetime
from turn_selection import choose, daily_priority


def path(source, target, status='healthy', rounds=3):
    return dict(source=source, target=target, status=status, goodRounds=rounds if status == 'healthy' else 0,
                ageSeconds=30, complete=True, lossPercent=0 if status == 'healthy' else 10, sendDropped=0)


class SelectionTests(unittest.TestCase):
    def test_daily_rotation_and_fallback(self):
        order = ['ali', '1145', 'main', '218', 'best']
        config = {'priority': order, 'dailyRotation': {'nodes': order[:2], 'startDate': '2026-12-20'}}
        midnight = datetime.datetime.fromisoformat('2026-12-20T16:00:00+00:00').timestamp()
        self.assertEqual(daily_priority(config, midnight - 1), order)
        tomorrow = daily_priority(config, midnight)
        self.assertEqual(tomorrow, ['1145', 'ali', 'main', '218', 'best'])
        self.assertEqual(daily_priority(config, midnight + 86400), order)
        paths = [path('probe', node) for node in order]
        self.assertEqual(choose(tomorrow, 'ali', paths)[0], '1145')
        paths[1] = path('probe', '1145', 'degraded')
        self.assertEqual(choose(tomorrow, '1145', paths, cooldown=True)[0], 'ali')
        paths[0] = path('probe', 'ali', 'degraded')
        self.assertEqual(choose(tomorrow, 'ali', paths)[0], 'main')
        config['priority'] = order[1:]
        self.assertEqual(daily_priority(config, midnight), order[1:])

    def test_severe_loss_with_healthy_control_switches_without_missing_source(self):
        failed = path('main', '1145', 'observing'); failed['lossPercent'] = 15.777778
        selected, states = choose(['1145', '218', 'main'], '1145',
                                  [failed, path('main', '218')], cooldown=True)
        self.assertEqual(states['1145'], 'degraded')
        self.assertEqual(selected, '218')

    def test_source_wide_failure_does_not_blame_all_destinations(self):
        rows = [path('main', '1145', 'observing'), path('main', '218', 'observing')]
        self.assertEqual(choose(['1145', '218'], '1145', rows)[1],
                         {'1145': 'unknown', '218': 'unknown'})

    def test_degraded_source_cannot_veto_independently_healthy_backups(self):
        priority = ['1145', 'main', '218', 'best']
        paths = [path('main', node, 'degraded') for node in ('1145', '218', 'best')]
        paths += [path('1145', 'main', 'degraded'), path('1145', '218'), path('1145', 'best')]
        selected, states = choose(priority, 'main', paths, cooldown=True)
        self.assertEqual(selected, '218')
        self.assertEqual(states, {'1145': 'unknown', 'main': 'degraded', '218': 'healthy', 'best': 'healthy'})
        paths[-2]['goodRounds'] = 2
        self.assertEqual(choose(priority, 'main', paths)[0], 'best')

    def test_small_loss_without_repeated_failures_waits(self):
        failed = path('main', '1145', 'observing'); failed['lossPercent'] = 1.5
        self.assertEqual(choose(['1145', '218'], '1145', [failed, path('main', '218')])[1]['1145'], 'unknown')

    def test_recovered_node_requires_three_good_rounds(self):
        self.assertEqual(choose(['1145', '218'], '218', [path('main', '1145', rounds=1), path('main', '218')])[0], '218')
        self.assertEqual(choose(['1145', '218'], '218', [path('main', '1145'), path('main', '218')])[0], '1145')

    def test_one_bad_source_does_not_remove_best(self):
        selected, _ = choose(['best', '1145', 'main'], 'best', [path('main', 'best', 'degraded'), path('1145', 'best')])
        self.assertEqual(selected, 'best')

    def test_confirmed_failure_selects_backup_and_recovers(self):
        paths = [path('main', 'best', 'degraded'), path('1145', 'best', 'degraded'), path('best', '1145')]
        self.assertEqual(choose(['best', '1145', 'main'], 'best', paths)[0], '1145')
        paths = [path('main', 'best'), path('1145', 'best'), path('best', '1145')]
        self.assertEqual(choose(['best', '1145', 'main'], '1145', paths)[0], 'best')

    def test_correlated_failures_switch_even_during_cooldown(self):
        paths = [path('main', 'best', 'observing'), path('1145', 'best', 'degraded'),
                 path('main', '1145')]
        selected, states = choose(['best', '1145', 'main'], 'best', paths, cooldown=True)
        self.assertEqual(selected, '1145')
        self.assertEqual(states['best'], 'degraded')

    def test_recovery_waits_for_contradictory_probe(self):
        paths = [path('main', 'best'), path('1145', 'best', 'degraded'), path('main', '1145')]
        selected, states = choose(['best', '1145', 'main'], '1145', paths)
        self.assertEqual(selected, '1145')
        self.assertEqual(states['best'], 'unknown')

    def test_stale_data_and_cooldown_hold_current(self):
        self.assertEqual(choose(['best', '1145', 'main'], '1145', [path('main', 'best')], cooldown=True)[0], '1145')
        value = path('main', 'best'); value['ageSeconds'] = 1000
        self.assertEqual(choose(['best', '1145', 'main'], '1145', [value])[0], '1145')

    def test_main_is_last_healthy_fallback_even_during_cooldown(self):
        paths = [path('main', 'best', 'degraded'), path('1145', 'best', 'degraded'),
                 path('main', '1145', 'degraded'), path('best', '1145', 'degraded'), path('best', 'main')]
        self.assertEqual(choose(['best', '1145', 'main'], '1145', paths, cooldown=True)[0], 'main')


@unittest.skipUnless(importlib.util.find_spec('fcntl'), 'Linux publication locking')
class PublicationTests(unittest.TestCase):
    def test_export_and_local_backup_cannot_reintroduce_unhealthy_node(self):
        deploy = pathlib.Path(__file__).resolve().parent.parent
        export = runpy.run_path(str(deploy / 'export-turn-selection.py'))['export']
        backups = runpy.run_path(str(deploy / 'sync-turn-selection.py'))['turn_backups']
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            nodes = {name: {'id': name, 'urls': ['turn:' + name + '.example:3478?transport=udp'], 'secret': 'fixture'}
                     for name in ['218', 'best', '1145', 'main', 'ali']}
            config = {'nodes': list(nodes.values()), 'priority': list(nodes),
                      'selectionState': str(root / 'state.json'), 'activeConfig': str(root / 'active.json')}
            health = {'218': 'healthy', 'best': 'healthy', '1145': 'degraded', 'main': 'unknown', 'ali': 'unknown'}
            (root / 'state.json').write_text(json.dumps(dict(selected='218', evaluatedAt=1, switchedAt=1, health=health)))
            (root / 'active.json').write_text(json.dumps({'urls': nodes['218']['urls'], 'sharedSecret': 'fixture'}))
            (root / 'config.json').write_text(json.dumps(config))
            exported = export(root / 'config.json')
            self.assertEqual([n['urls'] for n in exported['backups']], [nodes['best']['urls']])
            local = [{'urls': n['urls'], 'sharedSecret': 'fixture'} for n in nodes.values()]
            (root / 'local.json').write_text(json.dumps(local))
            actual = backups(exported, {'nodes': nodes, 'backupFile': str(root / 'local.json')}, nodes['218']['urls'])
            self.assertEqual([n['urls'] for n in actual], [nodes['best']['urls']])

            order = ['1145', 'ali', 'main', '218', 'best']
            state = dict(selected='218', evaluatedAt=2, switchedAt=1, priority=order,
                         health={node: 'healthy' for node in nodes})
            (root / 'state.json').write_text(json.dumps(state))
            exported = export(root / 'config.json')
            self.assertEqual([n['urls'] for n in exported['backups']], [nodes[k]['urls'] for k in order[:3]])
