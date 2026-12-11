"""Snapshot storage: clean copies, history filters, per-visit lookup, cleanup."""
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

import phase3_database as db
import phase4_api as api
from test_search import request


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_db = db.DB_PATH
        self.old_snap = api.SNAPSHOTS_DIR
        db.DB_PATH = str(Path(self.tmp.name) / 'snapshots.db')
        db._SCHEMA_READY = False
        api.SNAPSHOTS_DIR = str(Path(self.tmp.name) / 'snapshots')
        os.makedirs(os.path.join(api.SNAPSHOTS_DIR, 'clean'), exist_ok=True)

    def tearDown(self):
        db.DB_PATH = self.old_db
        db._SCHEMA_READY = False
        api.SNAPSHOTS_DIR = self.old_snap
        self.tmp.cleanup()

    def save(self, label, ts, name, appearance_id=None, clean=True):
        """Write both files and one DB row (like the detector's worker)."""
        ann_rel = f'snapshots/{name}.jpg'
        ann_abs = os.path.join(api.SNAPSHOTS_DIR, f'{name}.jpg')
        with open(ann_abs, 'wb') as f:
            f.write(b'annotated')
        clean_rel = None
        if clean:
            clean_rel = f'snapshots/clean/{name}.jpg'
            with open(os.path.join(api.SNAPSHOTS_DIR, 'clean', f'{name}.jpg'), 'wb') as f:
                f.write(b'clean')
        db.log_snapshot(label, ann_rel, ts, clean_path=clean_rel,
                        appearance_id=appearance_id)
        return ann_rel, clean_rel

    def test_clean_path_and_appearance_are_stored(self):
        self.save('keys', '2026-12-01 10:00:00', 'keys_a', appearance_id=7)
        row = db.get_latest_snapshot('keys')
        self.assertEqual(row['clean_path'], 'snapshots/clean/keys_a.jpg')
        self.assertEqual(row['appearance_id'], 7)
        self.assertEqual(row['image_path'], 'snapshots/keys_a.jpg')

    def test_history_lists_old_photos_newest_first_with_filters(self):
        self.save('keys', '2026-12-01 10:00:00', 'keys_old')
        self.save('keys', '2026-12-02 10:00:00', 'keys_new')
        self.save('phone', '2026-12-02 11:00:00', 'phone_new')

        rows = db.list_snapshots()
        self.assertEqual([r['image_path'] for r in rows],
                         ['snapshots/phone_new.jpg', 'snapshots/keys_new.jpg',
                          'snapshots/keys_old.jpg'])
        self.assertEqual([r['timestamp'] for r in rows][1], '2026-12-02 10:00:00')

        self.assertEqual(len(db.list_snapshots(object_name='keys')), 2)
        self.assertEqual(len(db.list_snapshots(since='2026-12-02 00:00:00')), 2)
        self.assertEqual(len(db.list_snapshots(until='2026-12-01 23:59:59')), 1)
        self.assertEqual(len(db.list_snapshots(limit=1)), 1)

    def test_photo_for_one_visit_and_nearest_time(self):
        self.save('keys', '2026-12-01 10:00:00', 'keys_a', appearance_id=7)
        self.save('keys', '2026-12-01 10:05:00', 'keys_b', appearance_id=7)
        self.save('keys', '2026-12-01 12:00:00', 'keys_c', appearance_id=8)

        row = db.get_snapshot_for_appearance(7)
        self.assertEqual(row['image_path'], 'snapshots/keys_b.jpg')  # newest for visit
        self.assertIsNone(db.get_snapshot_for_appearance(99))

        near = db.get_nearest_snapshot('keys', '2026-12-01 11:58:00', tolerance_s=300)
        self.assertEqual(near['image_path'], 'snapshots/keys_c.jpg')
        self.assertIsNone(db.get_nearest_snapshot('keys', '2026-12-01 18:00:00'))

    def test_cleanup_deletes_old_rows_and_files_but_keeps_newest_per_object(self):
        self.save('keys', '2026-12-01 10:00:00', 'keys_old')
        self.save('keys', '2026-12-02 10:00:00', 'keys_new')
        self.save('phone', '2026-12-01 09:00:00', 'phone_old')

        deleted = db.cleanup_snapshots(keep_days=1)
        names = sorted(Path(r['image_path']).name for r in deleted)
        self.assertEqual(names, ['keys_old.jpg'])
        # The newest photo per object is protected even though it is old too.
        self.assertIsNotNone(db.get_latest_snapshot('phone'))
        self.assertIsNotNone(db.get_latest_snapshot('keys'))

        # Without the per-object protection, everything older than the cutoff goes.
        rest = db.cleanup_snapshots(keep_days=0, keep_latest_per_object=False)
        self.assertEqual(len(rest), 2)
        self.assertEqual(db.list_snapshots(), [])

    def test_api_history_lookup_and_cleanup(self):
        self.save('keys', '2026-12-01 10:00:00', 'keys_a', appearance_id=7)
        self.save('keys', '2026-12-02 10:00:00', 'keys_b', appearance_id=7)

        status, rows = self.run_api('GET', '/snapshots', {'object': 'keys'})
        self.assertEqual(status, 200)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]['timestamp'], '2026-12-02 10:00:00')
        self.assertTrue(rows[0]['image_url'].endswith('/image'))
        self.assertTrue(rows[0]['clean_image_url'].endswith('/clean'))

        status, row = self.run_api('GET', '/snapshots/at',
                                   {'label': 'keys', 'time': '2026-12-01 10:01:00'})
        self.assertEqual(status, 200)
        self.assertEqual(row['image_path'], 'snapshots/keys_a.jpg')

        status, row = self.run_api('GET', '/snapshots/by-appearance/7')
        self.assertEqual(status, 200)
        self.assertEqual(row['image_path'], 'snapshots/keys_b.jpg')

        status, result = self.run_api('POST', '/snapshots/cleanup',
                                      {'keep_days': 0, 'keep_latest': 'false'})
        self.assertEqual(status, 200)
        self.assertEqual(result['deleted'], 2)
        self.assertEqual(result['files_deleted'], 4)  # annotated + clean for each
        self.assertFalse(os.path.exists(os.path.join(api.SNAPSHOTS_DIR, 'keys_a.jpg')))

    def run_api(self, method, path, query=None):
        import asyncio
        status, data = asyncio.run(request(method, path, query))
        return status, data

    def test_old_database_gains_new_columns(self):
        conn = sqlite3.connect(db.DB_PATH)
        conn.execute("""CREATE TABLE snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            object_name TEXT NOT NULL,
            image_path TEXT NOT NULL,
            timestamp TEXT NOT NULL)""")
        conn.execute("INSERT INTO snapshots (object_name, image_path, timestamp) "
                     "VALUES ('keys', 'snapshots/k.jpg', '2026-12-01 10:00:00')")
        conn.commit()
        conn.close()

        db._SCHEMA_READY = False
        db.create_database()
        row = db.get_latest_snapshot('keys')
        self.assertIsNone(row['clean_path'])
        self.assertIsNone(row['appearance_id'])


if __name__ == '__main__':
    unittest.main()
