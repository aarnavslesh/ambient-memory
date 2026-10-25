"""Regression coverage for history, geometry, predictions and service health."""
import asyncio
import json
import tempfile
import time
import unittest
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import phase3_database as db
import phase3_hotzones as hz
import phase4_api as api
from test_search import request


class FeatureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_path = db.DB_PATH
        db.DB_PATH = str(Path(self.tmp.name) / 'features.db')
        db._SCHEMA_READY = False
        hz._zones_cache = None

    def tearDown(self):
        db.DB_PATH = self.old_path
        db._SCHEMA_READY = False
        hz._zones_cache = None
        self.tmp.cleanup()

    def visit(self, label, timestamp, box=(10, 10, 60, 60), end=None):
        track = db.new_track_id()
        db.upsert_appearance(track, label, box, timestamp, .9)
        if end:
            db.close_appearance(track, end)
        return track

    def test_every_read_endpoint_on_empty_database(self):
        for path in ['/health', '/stats', '/detections', '/appearances', '/find',
                     '/corrections', '/zones', '/hotzones', '/active-now', '/rooms', '/detector-status',
                     '/search', '/room-hotzone']:
            with self.subTest(path=path):
                status, _ = asyncio.run(request('GET', path, {'label': 'phone'}))
                self.assertEqual(status, 200)

    def test_detection_filters_apply_before_limit(self):
        db.log_detection('keys', .9, (1, 1, 20, 20), (720, 1280), '2026-10-24 12:00:00')
        for _ in range(10):
            db.log_detection('phone', .8, (1, 1, 20, 20), (720, 1280))
        status, rows = asyncio.run(request('GET', '/detections', {'label': 'keys', 'limit': 1}))
        self.assertEqual(status, 200)
        self.assertEqual([r['label'] for r in rows], ['keys'])
        self.assertEqual(asyncio.run(request('GET', '/detections', {'label': 'keys', 'since': '2026-10-25 00:00:00'}))[1], [])
        for endpoint in ['/detections', '/appearances']:
            for limit in [0, -1, 501]:
                self.assertEqual(asyncio.run(request('GET', endpoint, {'limit': limit}))[0], 422)

    def test_zone_validation_upsert_delete_and_cache(self):
        payload = {'name': ' desk ', 'x1': 0, 'y1': 0, 'x2': 320, 'y2': 180}
        hz._zones_cached()
        self.assertEqual(asyncio.run(request('POST', '/zones', body=payload))[0], 200)
        self.assertEqual(hz._zone_for_box_from_db((10, 10, 40, 40)), 'desk')
        rows = asyncio.run(request('GET', '/zones'))[1]
        self.assertEqual(rows[0]['nx2'], .25)
        self.assertEqual(rows[0]['ny2'], .25)
        payload['x2'] = 640
        self.assertEqual(asyncio.run(request('POST', '/zones', body=payload))[0], 200)
        self.assertEqual(len(db.get_zones()), 1)
        for change in [{'name': ' '}, {'x1': -1}, {'x2': 1281}, {'x2': 0}, {'y2': 721}]:
            self.assertEqual(asyncio.run(request('POST', '/zones', body={**payload, **change}))[0], 422)
        self.assertEqual(asyncio.run(request('DELETE', '/zones/desk'))[0], 200)
        self.assertEqual(db.get_zones(), [])
        self.assertEqual(asyncio.run(request('DELETE', '/zones/desk'))[0], 404)

    def test_stale_visits_are_not_active_and_reads_preserve_rows(self):
        old = self.visit('keys', '2020-01-01 00:00:00')
        self.visit('phone', time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime()))
        self.assertEqual([r['label'] for r in hz.get_active_now()], ['phone'])
        rows = db.get_appearances(merged=False)
        self.assertIsNotNone(next(r for r in rows if r['label'] == 'keys')['left_at'])
        with closing(db.get_connection()) as conn:
            self.assertIsNone(conn.execute('SELECT left_at FROM appearances WHERE track_id=?', (old,)).fetchone()[0])

    def test_visit_merge_handles_interleaved_labels(self):
        self.visit('phone', '2026-10-24 10:00:00', end='2026-10-24 10:00:10')
        self.visit('keys', '2026-10-24 10:00:11', end='2026-10-24 10:00:12')
        self.visit('phone', '2026-10-24 10:00:15', end='2026-10-24 10:00:20')
        rows = db.get_appearances(limit=None)
        self.assertEqual(len(rows), 2)
        self.assertEqual(next(r for r in rows if r['label'] == 'phone')['times_seen'], 2)

    def test_overlapping_objects_and_corrected_places_do_not_merge(self):
        self.visit('phone', '2026-10-24 10:00:00', end='2026-10-24 10:00:20')
        self.visit('phone', '2026-10-24 10:00:10', end='2026-10-24 10:00:30')
        self.assertEqual(len(db.get_appearances()), 2)
        rows = db.get_appearances(merged=False)
        rows[0]['first_seen'] = '2026-10-24 10:00:21'
        rows[0]['corrected_zone'] = 'drawer'
        self.assertEqual(len(db._merge_visits(sorted(rows, key=lambda r: r['first_seen']))), 2)

    def test_hotzone_ranks_all_visits_not_only_latest_five(self):
        for hour in range(10):
            ts = f'2026-10-24 {hour:02}:00:00'
            self.visit('phone', ts, end=ts)
        for hour in range(5):
            ts = f'2026-10-25 {hour:02}:00:00'
            self.visit('phone', ts, (1000, 600, 1100, 700), end=ts)
        top = hz.get_appearances_hotzones('phone', limit=1)[0]
        self.assertEqual(top['zone'], 'top-left')
        self.assertEqual(top['sightings'], 10)
        self.assertIsNone(hz.get_label_room_hotzone('unknown', current_room='office'))

    def test_recency_is_utc_and_tracks_current_time(self):
        ts = '2026-10-01 00:00:00'
        start = datetime(2026, 10, 1, tzinfo=timezone.utc).timestamp()
        self.assertEqual(hz._parse_ts(ts), start)
        with patch('phase3_hotzones.time.time', return_value=start + 30 * 86400):
            self.assertAlmostEqual(hz._recency_weight(ts), .5)
            self.assertAlmostEqual(hz._recency_weight(ts, half_life_days=15), .25)
        with patch('phase3_hotzones.time.time', return_value=start + 60 * 86400):
            self.assertAlmostEqual(hz._recency_weight(ts), .25)

    def test_hotzone_named_and_grid_geometry(self):
        db.add_zone('desk', (0, 0, 640, 360))
        self.visit('phone', '2026-10-24 12:00:00')
        _, rows = asyncio.run(request('GET', '/hotzones', {'label': 'phone'}))
        self.assertEqual((rows[0]['zone_w'], rows[0]['zone_h']), (.5, .5))
        self.assertGreater(api._grid_zone_rect('bottom-right')[2], 0)

    def test_heartbeat_requires_fresh_timestamp_and_live_pid(self):
        path = Path(self.tmp.name) / 'status.json'
        fresh = {'is_active': True, 'fps': 8, 'objects': 1, 'labels': ['phone'],
                 'last_detection': time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime())}
        with patch.object(api, 'DETECTOR_STATUS_FILE', str(path)), patch.object(api, '_is_detector_running', return_value=True):
            path.write_text(json.dumps(fresh))
            self.assertTrue(api.detector_status()['is_active'])
            path.write_text(json.dumps({**fresh, 'last_detection': '2020-01-01 00:00:00'}))
            self.assertFalse(api.detector_status()['is_active'])
            path.write_text('broken')
            self.assertFalse(api.detector_status()['is_active'])
            path.write_text(json.dumps(fresh))
            with patch.object(api, '_is_detector_running', return_value=False):
                self.assertFalse(api.detector_status()['is_active'])
