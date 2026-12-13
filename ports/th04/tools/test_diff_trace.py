"""Portable comparator regression tests: python -m unittest discover -s tools -p test_diff_trace.py"""
import io
import json
from pathlib import Path
import tempfile
import unittest
import diff_trace as d


class DiffTraceTests(unittest.TestCase):
    def row(self, f, **kw):
        row = dict(type='frame', stage=0, frame=f, px=3072, py=5120,
                   ring_p=0, ring_crc32=123, lcg_seed=456, power=1,
                   score=0, score_delta=0, lives=3, bombs=2, hit=0)
        row.update(kw)
        return row

    def compare(self, golden, port):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp)/'actual.jsonl'
            p.write_text('\n'.join(map(json.dumps, port)), encoding='utf8')
            details = io.StringIO()
            g = {'init': golden[0], 'frames': {r['frame']: d.normalize(r) for r in golden}}
            return d.compare(4, g, p, details), [json.loads(s) for s in details.getvalue().splitlines()]

    def test_resident_exact_offsets_and_unavailable_fields(self):
        b = bytearray(64)
        b[:11] = b'HUMAConfig\0'
        b[11:16] = bytes([4, 6, 1, 2, 0])
        b[17:19] = bytes([3, ord('1')])
        b[25], b[49], b[50], b[62] = 1, 7, 9, 2
        r = d.resident(b.hex())
        self.assertEqual((r['lives'], r['credit_lives'], r['bombs'], r['difficulty']), (4, 6, 1, 0))
        self.assertEqual((r['chara'], r['shot'], r['misses'], r['bombs_used'], r['demo']), (1, 1, 7, 9, 2))
        for field in ('playperf', 'turbo', 'power', 'continues', 'score'):
            self.assertNotIn(field, r)
        b.extend(bytes(10)); b[73] = 1
        self.assertEqual(d.resident(b.hex())['turbo'], 1)

    def test_score_pending_uses_tens(self):
        self.assertEqual(d.normalize(self.row(1, score=1001, score_delta=7))['score_total'], 1071)

    def test_gap_not_fabricated_as_match(self):
        initial = self.row(0, type='stage_init')
        r, details = self.compare([self.row(0), self.row(2, px=3008)],
                                  [initial, self.row(0), self.row(1, interpolated=True), self.row(2, px=2944)])
        self.assertEqual(r['first_divergence']['frame'], 2)
        self.assertTrue(r['first_divergence']['dropped_poll_at_or_before'])
        self.assertTrue(r['first_divergence']['input_interpolation_at_or_before'])
        self.assertTrue(details[1]['interpolated'])
        self.assertEqual(details[1]['differences'], {})
        self.assertIn('playperf', r['unavailable_golden_fields'])

    def test_demo_gap_is_not_input_interpolation(self):
        r, _ = self.compare([self.row(0), self.row(2, px=3008)],
                            [self.row(0, type='stage_init'), self.row(0), self.row(1), self.row(2)])
        self.assertTrue(r['first_divergence']['dropped_poll_at_or_before'])
        self.assertFalse(r['first_divergence']['input_interpolation_at_or_before'])

    def test_initialization_is_not_post_update_frame_zero(self):
        r, _ = self.compare([self.row(0), self.row(1)],
                            [self.row(0, type='stage_init'), self.row(0, px=999), self.row(1)])
        self.assertIsNone(r['first_divergence'])
        self.assertEqual(r['exact_observed_frames'], 2)

    def test_missing_actual_endpoint_and_multiple_fields(self):
        r, _ = self.compare([self.row(0), self.row(1), self.row(2)],
                            [self.row(0, type='stage_init'), self.row(1, px=999, ring_p=2)])
        self.assertEqual(list(r['first_divergence']['fields']), ['px', 'ring_p'])
        self.assertEqual(r['actual_end_frame'], 1)
        self.assertIn('missing_frame', r['end_differences'])
        self.assertEqual(r['common_end_frame'], 1)


class V2Tests(unittest.TestCase):
    row = DiffTraceTests.row

    def compare(self, golden, port, events=()):
        with tempfile.TemporaryDirectory() as temp:
            gp, ap = Path(temp)/'golden.jsonl', Path(temp)/'actual.jsonl'
            init = dict(golden[0], type='stage_init', frame=0, segment=1)
            rows = [dict(type='session', schema_version=2), init]
            rows += [dict(r, segment=1) for r in golden]
            rows += list(events)
            gp.write_text('\n'.join(map(json.dumps, rows)), encoding='utf8')
            ap.write_text('\n'.join(map(json.dumps, port)), encoding='utf8')
            g = d.golden_segments(gp)[1]
            out = io.StringIO()
            result = d.compare(1, g, ap, out)
            return result, [json.loads(line) for line in out.getvalue().splitlines()]

    def test_v2_frame_zero_is_body_not_init(self):
        init = self.row(0, type='stage_init')
        r, _ = self.compare([self.row(0, px=999)], [init, self.row(0, px=999)])
        self.assertIsNone(r['first_divergence'])
        self.assertIn('px', r['initial_differences'])

    def test_missing_body_zero_is_counted_not_shifted(self):
        r, details = self.compare([self.row(1, input_key_det=36, input_shift=1, boundary_gap=2)],
                                 [self.row(0, type='stage_init'), self.row(0),
                                  self.row(1, key_det=36, shift=1)])
        self.assertEqual(r['dropped_polls'], 1)
        self.assertEqual(r['first_dropped_poll'], 0)
        self.assertEqual(r['exact_observed_frames'], 1)
        self.assertFalse(details[0]['golden_observed'])
        self.assertEqual(r['capture_diagnostics']['boundary_gaps'], [{'frame': 1, 'boundary_gap': 2}])

    def test_candidate_preference_and_v1_fallback(self):
        raw = dict(key_det=0, shift=0, input_key_det=36, input_shift=1,
                   input_source='transient-poll-unverified')
        r, _ = self.compare([self.row(0, **raw)],
                            [self.row(0, type='stage_init'), self.row(0, key_det=36, shift=1)])
        self.assertIsNone(r['first_divergence'])
        self.assertEqual(r['field_counts']['input_key_det']['match'], 1)
        self.assertEqual(d.normalize({'key_det': 32, 'shift': 0})['input_key_det'], 32)
        self.assertEqual(d.normalize({'input_key_det': 0, 'key_det': 32})['input_key_det'], 0)

    def test_new_fields_exact_counts_and_first_mismatches(self):
        fields = ('playperf', 'score_delta_frame', 'extends_gained', 'dream',
                  'dream_score', 'stage_graze', 'bombing', 'bomb_frame', 'turbo_mode',
                  'item_playperf_raise', 'item_drop_cycle')
        g = self.row(0, **dict.fromkeys(fields, 1))
        p = self.row(0, **dict.fromkeys(fields, 2))
        r, _ = self.compare([g], [self.row(0, type='stage_init'), p])
        for field in fields:
            self.assertIn(field, r['first_by_field'])
            self.assertEqual(r['field_counts'][field], dict(match=0, mismatch=1, unavailable=0))

    def test_optional_fields_absent_are_unavailable(self):
        r, _ = self.compare([self.row(0, bombing=1)],
                            [self.row(0, type='stage_init'), self.row(0)])
        self.assertNotIn('bombing', r['first_by_field'])
        self.assertEqual(r['field_counts']['bombing']['unavailable'], 1)

    def test_state_events_summaries_and_unknown_rows(self):
        events = [dict(type='state_event', segment=1, frame=0, event='stationary',
                       changes=dict(lives=2)), dict(type='resumed', segment=1),
                  dict(type='exit', segment=1), dict(type='future_extra'),
                  dict(type='summary', dropped_frames=3, recorded_frames=1)]
        r, _ = self.compare([self.row(0)], [self.row(0, type='stage_init'), self.row(0)], events)
        diag = r['capture_diagnostics']
        self.assertEqual(diag['event_counts']['stationary'], 1)
        self.assertEqual(diag['event_counts']['resumed'], 1)
        self.assertEqual(diag['event_counts']['exit'], 1)
        self.assertEqual(diag['summaries'][0]['dropped_frames'], 3)
        self.assertEqual(r['schema_version'], 2)

    def test_attribution_logic_input_and_capture(self):
        for source, gap, actual_key, expected in [
                ('port_consumed', 1, 32, 'engine_logic_divergence'),
                ('port_consumed', 1, 36, 'input_divergence'),
                ('idle-only-unverified', 2, 32, 'possible_recorder_capture_artifact')]:
            g = self.row(0, input_key_det=32, input_shift=0, input_source=source, boundary_gap=gap)
            p = self.row(0, px=999, key_det=actual_key, shift=0)
            r, _ = self.compare([g], [self.row(0, type='stage_init'), p])
            first = r['first_divergence']
            self.assertEqual(first['attribution'], expected)
            self.assertEqual(first['nearby_input_evidence'][0]['golden_input_source'], source)
        g = self.row(0, input_key_det=0, input_shift=0, input_source='idle-only-unverified')
        r, _ = self.compare([g], [self.row(0, type='stage_init'), self.row(0, px=999, key_det=0, shift=0)])
        self.assertIn('unverified_zero_candidate_at_or_before_divergence', r['first_divergence']['capture_risk_reasons'])

    def test_boundary_gap_event_and_extra_actual_rows(self):
        events = [dict(type='boundary_gap', segment=1, frame=0, dropped_frames=1)]
        r, _ = self.compare([self.row(0, input_key_det=32, input_shift=0)],
                            [dict(type='session'), self.row(0, type='stage_init'),
                             dict(type='state_event', stage=0, frame=0),
                             self.row(0, px=999, key_det=32, shift=0), dict(type='summary')], events)
        self.assertEqual(r['capture_diagnostics']['event_counts']['boundary_gap'], 1)
        self.assertIn('boundary_gap_event', r['first_divergence']['capture_risk_reasons'])
        self.assertEqual(r['first_divergence']['attribution'], 'possible_recorder_capture_artifact')

    def test_cli_full_coverage_v2_success(self):
        with tempfile.TemporaryDirectory() as temp:
            gp, ap = Path(temp)/'g.jsonl', Path(temp)/'a.jsonl'
            rows = [dict(self.row(0), type='stage_init', segment=1, schema_version=2),
                    dict(self.row(0), segment=1)]
            for path in (gp, ap):
                path.write_text('\n'.join(map(json.dumps, rows)))
            from contextlib import redirect_stdout
            with redirect_stdout(io.StringIO()):
                self.assertEqual(d.main([str(gp), '--segment', '1', '--actual', str(ap)]), 0)

    def test_full_resident_and_schema_without_session(self):
        b = bytearray(256); b[:11] = b'HUMAConfig\0'; b[73] = 1
        self.assertEqual(d.resident(b.hex())['resident_turbo_mode'], 1)
        self.assertTrue(d.is_v2({'resident_hex': b.hex()}))
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'v2.jsonl'
            rows = [dict(self.row(0), type='stage_init', segment=1),
                    dict(self.row(0), segment=1, input_key_det=32)]
            path.write_text('\n'.join(map(json.dumps, rows)), encoding='utf8')
            self.assertEqual(d.golden_segments(path)[1]['schema_version'], 2)

    def test_cli_missing_segment_is_explicit(self):
        with tempfile.TemporaryDirectory() as temp:
            gp = Path(temp)/'g.jsonl'
            gp.write_text(json.dumps(dict(self.row(0), type='stage_init', segment=1)))
            with self.assertRaisesRegex(ValueError, 'lacks segment.*0'):
                d.main([str(gp), '--segment', '0', '--actual', str(gp)])

    def test_cli_missing_body_returns_failure_even_when_observed_match(self):
        with tempfile.TemporaryDirectory() as temp:
            gp, ap = Path(temp)/'g.jsonl', Path(temp)/'a.jsonl'
            init = dict(self.row(0), type='stage_init', segment=1, schema_version=2)
            gp.write_text('\n'.join(map(json.dumps, [init, dict(self.row(1), segment=1)])))
            ap.write_text('\n'.join(map(json.dumps, [init, self.row(0), self.row(1)])))
            from contextlib import redirect_stdout
            with redirect_stdout(io.StringIO()):
                self.assertEqual(d.main([str(gp), '--segment', '1', '--actual', str(ap)]), 1)


class V3SlimTests(unittest.TestCase):
    """schema_version 3: stage_init stays full, frame rows are slim."""
    row = DiffTraceTests.row

    def slim(self, f, **kw):
        row = dict(type='frame', frame=f, px=3072, py=5120, ring_p=0, lcg_seed=456,
                   power=1, score=0, score_delta=0, lives=3, bombs=2, hit=0,
                   input_key_det=0, input_shift=0, miss_count=0, bombs_used=0)
        row.update(kw)
        return row

    def write(self, frames, events=(), session=True, init_extra=None):
        resident = bytearray(256)
        resident[:11] = b'HUMAConfig\0'
        init = dict(self.row(0), type='stage_init', segment=1, schema_version=3,
                    rank=2, turbo_mode=0, playperf_min=18, playperf_max=20,
                    ring_crc32=123, credit_lives=6, credit_bombs=2,
                    resident_hex=resident.hex(), resident_rank=2,
                    resident_turbo_mode=0, slow_frames=0, frames=0,
                    end_sequence=0, demo_stage=0, demo_num=0, zunsoft_shown=1,
                    playchar_ascii=ord('1'), shottype=1, continues=0,
                    score_raw='0000000000000000', total_slow_frames=0,
                    overlay1=0x62B3, host_seconds=1.0)
        if init_extra:
            init.update(init_extra)
        rows = ([dict(type='session', schema_version=3)] if session else []) + [init]
        rows += [dict(r, segment=1) for r in frames]
        rows += list(events)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'v3.jsonl'
            path.write_text('\n'.join(map(json.dumps, rows)), encoding='utf8')
            return d.golden_segments(path)[1]

    def test_inherits_static_fields_and_defaults_boundary_gap(self):
        g = self.write([self.slim(0), self.slim(1, px=3008)])
        self.assertEqual(g['schema_version'], 3)
        for f in (0, 1):
            row = g['frames'][f]
            self.assertEqual(row['rank'], 2)
            self.assertEqual(row['turbo_mode'], 0)
            self.assertEqual(row['playperf_min'], 18)
            self.assertEqual(row['ring_crc32'], 123)
            self.assertEqual(row['credit_lives'], 6)
            self.assertEqual(row['resident_turbo_mode'], 0)
            self.assertEqual(row['boundary_gap'], 1)

    def test_carry_forward_after_a_frame_changes_the_value(self):
        g = self.write([self.slim(0), self.slim(1, rank=3), self.slim(2)])
        self.assertEqual([g['frames'][f]['rank'] for f in (0, 1, 2)], [2, 3, 3])

    def test_conditional_change_is_inherited_to_later_frames(self):
        g = self.write([self.slim(0), self.slim(1, ring_crc32=999, boundary_gap=2),
                        self.slim(2)])
        self.assertEqual(g['frames'][1]['ring_crc32'], 999)
        self.assertEqual(g['frames'][2]['ring_crc32'], 999)
        self.assertEqual(g['frames'][1]['boundary_gap'], 2)
        self.assertEqual(g['frames'][2]['boundary_gap'], 1)

    def test_shot_hit_counter_compared_only_when_both_sides_have_it(self):
        g = self.write([self.slim(0, shot_hit_counter=7),
                        self.slim(1, shot_hit_counter=7, rank=3)])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'a.jsonl'
            rows = [dict(self.row(0), type='stage_init', segment=1),
                    dict(self.row(0), type='frame', rank=2, shot_hit_counter=7),
                    dict(self.row(1), type='frame', rank=3, shot_hit_counter=9)]
            path.write_text('\n'.join(map(json.dumps, rows)), encoding='utf8')
            r = d.compare(1, g, path)
            self.assertEqual(r['field_counts']['shot_hit_counter'],
                             dict(match=1, mismatch=1, unavailable=0))
            self.assertIn('shot_hit_counter', r['first_by_field'])
        g = self.write([self.slim(0, shot_hit_counter=7)])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'a.jsonl'
            rows = [dict(self.row(0), type='stage_init', segment=1),
                    dict(self.row(0), type='frame')]
            path.write_text('\n'.join(map(json.dumps, rows)), encoding='utf8')
            r = d.compare(1, g, path)
            self.assertEqual(r['field_counts']['shot_hit_counter']['unavailable'], 1)

    def test_miss_count_scalar_replaces_resident_offset(self):
        g = self.write([self.slim(0, miss_count=4, bombs_used=5)])
        self.assertEqual(g['frames'][0]['misses'], 4)
        self.assertEqual(g['frames'][0]['bombs_used'], 5)
        self.assertNotIn('resident_hex', g['frames'][0])

    def test_v2_frames_are_not_reinterpreted_as_v3(self):
        resident = bytearray(256)
        resident[:11] = b'HUMAConfig\0'
        init = dict(self.row(0), type='stage_init', segment=1, rank=2,
                    resident_hex=resident.hex())
        frame = self.slim(0)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'v2.jsonl'
            path.write_text('\n'.join(map(json.dumps, [init, dict(frame, segment=1)])),
                            encoding='utf8')
            g = d.golden_segments(path)[1]
            self.assertEqual(g['schema_version'], 2)
            self.assertNotIn('rank', g['frames'][0])

    def test_v3_cli_agrees_with_full_actual(self):
        with tempfile.TemporaryDirectory() as temp:
            gp, ap = Path(temp)/'g.jsonl', Path(temp)/'a.jsonl'
            gp.write_text('\n'.join(map(json.dumps, [
                dict(type='session', schema_version=3),
                dict(self.row(0), type='stage_init', segment=1, schema_version=3,
                     rank=2, turbo_mode=0, playperf_min=18, playperf_max=20,
                     ring_crc32=123),
                dict(self.slim(0), segment=1), dict(self.slim(1, rank=3), segment=1)])),
                encoding='utf8')
            full_init = dict(self.row(0), type='stage_init', segment=1, rank=2,
                             misses=0, bombs_used=0)
            full = [dict(self.row(0), type='frame', segment=1, rank=2,
                         misses=0, bombs_used=0),
                    dict(self.row(1), type='frame', segment=1, rank=3,
                         misses=0, bombs_used=0)]
            ap.write_text('\n'.join(map(json.dumps, [full_init] + full)), encoding='utf8')
            from contextlib import redirect_stdout
            with redirect_stdout(io.StringIO()):
                self.assertEqual(d.main([str(gp), '--segment', '1', '--actual', str(ap)]), 0)


if __name__ == '__main__':
    unittest.main()
