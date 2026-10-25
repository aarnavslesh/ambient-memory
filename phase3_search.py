"""Search recorded observations and apply reversible, local user corrections."""
import sqlite3
import time

import phase3_database as db


def _observation_query():
    # Include each visit's latest measured position, since raw detections are
    # emitted only on label-set changes. Never infer intermediate positions.
    return """
        SELECT 'detection' AS kind, d.id, d.label AS original_label,
               d.timestamp, d.confidence, d.x1, d.y1, d.x2, d.y2,
               d.frame_width, d.frame_height, 0 AS active,
               COALESCE(c.label, d.label) AS label, c.zone AS corrected_zone,
               c.target_id IS NOT NULL AS corrected, COALESCE(c.dismissed, 0) AS dismissed,
               c.updated_at
        FROM detections d LEFT JOIN sighting_corrections c
        ON c.kind = 'detection' AND c.target_id = d.id
        UNION ALL
        SELECT 'appearance', a.id, a.label, a.last_seen, a.avg_conf,
               a.last_x1, a.last_y1, a.last_x2, a.last_y2, 1280, 720,
               a.left_at IS NULL AND a.last_seen >= ?,
               COALESCE(c.label, a.label), c.zone,
               c.target_id IS NOT NULL, COALESCE(c.dismissed, 0), c.updated_at
        FROM appearances a LEFT JOIN sighting_corrections c
        ON c.kind = 'appearance' AND c.target_id = a.id
    """


def _sighting(row, zones):
    r = dict(row)
    coords = tuple(r[k] for k in ('x1', 'y1', 'x2', 'y2'))
    fw, fh = r['frame_width'] or 1280, r['frame_height'] or 720
    original_zone = db.zone_for_box(coords, (fh, fw), zones) if all(v is not None for v in coords) else 'somewhere'
    box = dict(zip(('x1', 'y1', 'x2', 'y2'), coords)) if all(v is not None for v in coords) else None
    if box:
        box.update(frame_w=fw, frame_h=fh)
    return {
        'id': str(r['id']), 'kind': r['kind'], 'label': r['label'],
        'original_label': r['original_label'], 'zone': r['corrected_zone'] or original_zone,
        'original_zone': original_zone, 'timestamp': r['timestamp'],
        'confidence': r['confidence'], 'active': bool(r['active']) and not bool(r['dismissed']),
        # A manually corrected place has no measured bounding box of its own.
        'box': None if r['corrected_zone'] else box,
        'corrected': bool(r['corrected']), 'dismissed': bool(r['dismissed']),
    }


def find_sightings(label=None, zone=None, since=None, until=None, limit=100, *, corrections_only=False):
    db.create_database()
    zones = db.get_zones()
    conditions = ['corrected = 1'] if corrections_only else ['dismissed = 0']
    args = [time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime(time.time() - 300))]
    if label:
        # Match at a word start: "phone" must not return "headphones".
        # instr also treats %, _ and quotes literally.
        conditions.append("instr(' ' || lower(label), ' ' || lower(?)) > 0")
        args.append(label)
    if since:
        conditions.append('timestamp >= ?')
        args.append(since)
    if until:
        conditions.append('timestamp < ?')
        args.append(until)
    order = 'updated_at DESC, timestamp DESC' if corrections_only else 'timestamp DESC, kind, id DESC'
    sql = f"SELECT * FROM ({_observation_query()}) WHERE {' AND '.join(conditions)} ORDER BY {order}"
    conn = db.get_connection()
    try:
        conn.row_factory = sqlite3.Row
        sightings = []
        for row in conn.execute(sql, args):
            sighting = _sighting(row, zones)
            if zone and sighting['zone'].casefold() != zone.casefold():
                continue
            sightings.append(sighting)
            if len(sightings) > limit:
                break
        return {'sightings': sightings[:limit], 'has_more': len(sightings) > limit}
    finally:
        conn.close()


def save_correction(kind, target_id, *, label=None, zone=None, dismissed=False):
    db.create_database()
    table = {'detection': 'detections', 'appearance': 'appearances'}[kind]
    conn = db.get_connection()
    try:
        if not conn.execute(f'SELECT 1 FROM {table} WHERE id = ?', (target_id,)).fetchone():
            raise LookupError('Sighting no longer exists')
        conn.execute('''INSERT INTO sighting_corrections (kind, target_id, label, zone, dismissed, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(kind, target_id) DO UPDATE SET
                        label=excluded.label, zone=excluded.zone,
                        dismissed=excluded.dismissed, updated_at=excluded.updated_at''',
                     (kind, target_id, label, zone, int(dismissed), db._now()))
        conn.commit()
    finally:
        conn.close()


def undo_correction(kind, target_id):
    db.create_database()
    conn = db.get_connection()
    try:
        conn.execute('DELETE FROM sighting_corrections WHERE kind = ? AND target_id = ?', (kind, target_id))
        conn.commit()
    finally:
        conn.close()
