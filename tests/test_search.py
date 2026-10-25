import asyncio
import json
import runpy
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import phase3_database as db
import phase3_hotzones as hz
import phase3_search as search
import phase4_api as api


async def request(method, path, query=None, body=None):
    """Exercise the ASGI app without opening a port or requiring an HTTP client."""
    messages = []
    async def receive():
        return {'type': 'http.request', 'body': json.dumps(body).encode() if body else b'', 'more_body': False}
    async def send(message):
        messages.append(message)
    await api.app({'type': 'http', 'http_version': '1.1', 'method': method,
                   'scheme': 'http', 'path': path, 'raw_path': path.encode(), 'root_path': '',
                   'query_string': urlencode(query or {}).encode(),
                   'headers': [(b'content-type', b'application/json')],
                   'client': ('127.0.0.1', 1234), 'server': ('test', 80)}, receive, send)
    status = next(m['status'] for m in messages if m['type'] == 'http.response.start')
    data = b''.join(m.get('body', b'') for m in messages if m['type'] == 'http.response.body')
    return status, json.loads(data) if data else None


class SearchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_path = db.DB_PATH
        db.DB_PATH = str(Path(self.tmp.name) / 'memory.db')
        db._SCHEMA_READY = False
        hz._zones_cache = None

    def tearDown(self):
        db.DB_PATH = self.old_path
        db._SCHEMA_READY = False
        hz._zones_cache = None
        self.tmp.cleanup()

    def detect(self, label='phone', timestamp='2026-10-24 12:00:00', box=(10, 10, 50, 50)):
        db.log_detection(label, .8, box, (720, 1280), timestamp)
        return db.get_recent_detections(1)[0]['id']

    def visit(self, label='phone', timestamp='2026-10-24 16:00:00'):
        track = db.new_track_id()
        db.upsert_appearance(track, label, (100, 100, 200, 200), timestamp, .9)
        return track, db.get_appearances(merged=False)[0]['id']

    def test_empty_install(self):
        self.assertEqual(search.find_sightings()['sightings'], [])
        self.assertEqual(hz.get_active_now(), [])
        self.assertEqual(hz.get_label_hotzones(), [])

    def test_local_day_utc_bounds_are_inclusive_exclusive(self):
        for ts in ('2026-10-23 18:29:59', '2026-10-23 18:30:00', '2026-10-24 18:29:59', '2026-10-24 18:30:00'):
            self.detect('keys', ts)
        rows = search.find_sightings(label='keys', since='2026-10-23 18:30:00', until='2026-10-24 18:30:00')['sightings']
        self.assertEqual([r['timestamp'] for r in rows], ['2026-10-24 18:29:59', '2026-10-23 18:30:00'])

    def test_place_filter_before_limit_and_multiple_objects(self):
        db.add_zone('my desk', (0, 0, 300, 300))
        self.detect('phone')
        self.detect('keys')
        self.detect('bottle', '2026-10-25 12:00:00', (1000, 600, 1100, 650))
        found = search.find_sightings(zone='MY DESK', limit=1)
        self.assertTrue(found['has_more'])
        self.assertEqual(found['sightings'][0]['label'], 'keys')
        self.assertEqual(len(search.find_sightings(zone='my desk')['sightings']), 2)
        self.assertEqual(search.find_sightings(zone='unknown')['sightings'], [])

    def test_latest_visit_position_wins_over_old_detection(self):
        self.detect()
        self.visit()
        rows = search.find_sightings(label='phone')['sightings']
        self.assertEqual(rows[0]['kind'], 'appearance')
        self.assertEqual(rows[0]['timestamp'], '2026-10-24 16:00:00')

    def test_no_inferred_position_inside_visit(self):
        track, _ = self.visit(timestamp='2026-10-23 12:00:00')
        db.upsert_appearance(track, 'phone', (100, 100, 200, 200), '2026-10-25 12:00:00', .9)
        self.assertEqual(search.find_sightings(since='2026-10-24 00:00:00', until='2026-10-25 00:00:00')['sightings'], [])

    def test_literal_search_and_unknown_label(self):
        self.detect('100%_widget')
        self.detect('phone')
        self.assertEqual(len(search.find_sightings(label='100%_')['sightings']), 1)
        self.assertEqual(search.find_sightings(label="' OR 1=1 --")['sightings'], [])
        self.assertEqual(search.find_sightings(label='unknown')['sightings'], [])

    def test_correction_persists_and_raw_evidence_is_unchanged(self):
        target = self.detect()
        search.save_correction('detection', target, label='wallet', zone='shelf')
        db._SCHEMA_READY = False  # same file reopened as on a process restart
        self.assertEqual(search.find_sightings(label='phone')['sightings'], [])
        row = search.find_sightings(label='wallet', zone='shelf')['sightings'][0]
        self.assertEqual(row['original_label'], 'phone')
        self.assertIsNone(row['box'])
        self.assertEqual(db.get_stats()['most_frequent'], 'wallet')
        self.assertEqual(hz.get_label_hotzones()[0]['zone'], 'shelf')
        with closing(db.get_connection()) as conn:
            self.assertEqual(conn.execute('SELECT label FROM detections WHERE id=?', (target,)).fetchone()[0], 'phone')
        search.undo_correction('detection', target)
        self.assertEqual(search.find_sightings(label='phone')['sightings'][0]['id'], str(target))

    def test_exclusion_and_undo_do_not_change_other_observations(self):
        first = self.detect()
        self.detect()
        search.save_correction('detection', first, dismissed=True)
        self.assertEqual(len(search.find_sightings()['sightings']), 1)
        self.assertEqual(db.get_stats()['total_detections'], 1)
        self.assertTrue(search.find_sightings(corrections_only=True)['sightings'][0]['dismissed'])
        search.undo_correction('detection', first)
        self.assertEqual(len(search.find_sightings()['sightings']), 2)

    def test_visit_correction_survives_detector_updates(self):
        track, target = self.visit()
        search.save_correction('appearance', target, label='wallet', zone='drawer')
        db.upsert_appearance(track, 'phone', (200, 200, 300, 300), '2026-10-24 17:00:00', .7)
        row = db.get_appearances(label='wallet')[0]
        self.assertEqual(row['corrected_zone'], 'drawer')
        self.assertEqual(row['last_seen'], '2026-10-24 17:00:00')
        self.assertEqual(api.appearances(label='wallet')[0]['zone_last'], 'drawer')
        self.assertEqual(hz.get_appearances_hotzones(label='wallet')[0]['zone'], 'drawer')

    def test_http_contract_and_validation(self):
        target = self.detect()
        status, result = asyncio.run(request('GET', '/find', {'label': 'phone'}))
        self.assertEqual(status, 200)
        self.assertEqual(result['sightings'][0]['id'], str(target))
        for query in ({'limit': 0}, {'since': 'yesterday'}, {'since': '2026-10-25 00:00:00', 'until': '2026-10-24 00:00:00'}):
            self.assertEqual(asyncio.run(request('GET', '/find', query))[0], 422)
        url = f'/corrections/detection/{target}'
        self.assertEqual(asyncio.run(request('PUT', url, body={'label': '   '}))[0], 422)
        self.assertEqual(asyncio.run(request('PUT', '/corrections/detection/9999', body={'label': 'wallet'}))[0], 404)
        self.assertEqual(asyncio.run(request('PUT', '/corrections/invalid/1', body={'label': 'wallet'}))[0], 422)
        self.assertEqual(asyncio.run(request('PUT', url, body={'label': 'wallet'}))[0], 204)
        self.assertEqual(asyncio.run(request('GET', '/corrections'))[1]['sightings'][0]['label'], 'wallet')
        self.assertEqual(asyncio.run(request('DELETE', url))[0], 204)

    def test_phone_does_not_match_headphones(self):
        self.detect('phone')
        self.detect('headphones')
        self.assertEqual([r['label'] for r in search.find_sightings(label='phone')['sightings']], ['phone'])

    def test_direct_start_registers_routes_once(self):
        with patch('uvicorn.run') as serve:
            runpy.run_path(str(Path(api.__file__)), run_name='__main__')
        serve.assert_called_once()
        routes = [r.path for r in serve.call_args.args[0].routes]
        self.assertIn('/find', routes)
        self.assertIn('/corrections/{kind}/{target_id}', routes)


if __name__ == '__main__':
    unittest.main()
