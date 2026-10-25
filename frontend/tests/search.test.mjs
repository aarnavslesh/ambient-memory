import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(file) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8').replace('import.meta.env.VITE_API_BASE', 'undefined');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const context = { exports: {}, Date };
  vm.runInNewContext(output, context);
  return context.exports;
}
const { parseSearch, canonicalLabel } = load('../src/lib/search.ts');
const { Simulator } = load('../src/ambient/simulator.ts');
const zones = ['my desk', 'shelf', 'front door'];
const now = () => new Date(2026, 9, 25, 12);

test('aliases and natural question wrappers', () => {
  for (const input of ['mobile', 'Mobile Phone', 'where is my mobile?', 'where did I leave my iphone?', 'find my cellphone']) {
    assert.equal(parseSearch(input, zones, now()).query.label, 'phone', input);
  }
  assert.equal(parseSearch('when were my keys last seen?', zones, now()).query.label, 'keys');
  assert.equal(canonicalLabel('monkey'), 'monkey');
  assert.equal(canonicalLabel('keyboard'), 'keyboard');
});

test('place queries return all objects, combined queries keep all constraints', () => {
  for (const input of ['what was on my desk?', 'what is on the desk?', 'my desk']) {
    const parsed = parseSearch(input, zones, now());
    assert.equal(parsed.query.label, undefined);
    assert.equal(parsed.query.zone, 'my desk');
    assert.equal(parsed.error, null);
  }
  const combined = parseSearch('mobile on my desk yesterday', zones, now());
  assert.equal(combined.query.label, 'phone');
  assert.equal(combined.query.zone, 'my desk');
  assert.equal(combined.dateLabel, 'yesterday');
  assert.equal(parseSearch('desk', zones, now()).query.label, 'desk');
  assert.equal(parseSearch('what was on the moon?', zones, now()).query.zone, 'moon');
  assert.match(parseSearch('on desk', ['my desk', 'the desk'], now()).error, /More than one/);
});

test('local dates become UTC boundaries, including DST', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Kolkata';
    const q = parseSearch('keys yesterday', zones, now()).query;
    assert.equal(q.since, '2026-10-23 18:30:00');
    assert.equal(q.until, '2026-10-24 18:30:00');
    process.env.TZ = 'America/New_York';
    const dst = parseSearch('phone on 2026-03-08', zones, now()).query;
    assert.equal(dst.since, '2026-03-08 05:00:00');
    assert.equal(dst.until, '2026-03-09 04:00:00');
  } finally {
    if (previous == null) delete process.env.TZ; else process.env.TZ = previous;
  }
});

test('invalid dates, conflicting dates, and empty queries are explicit', () => {
  assert.ok(parseSearch('keys 2026-02-30', zones, now()).error);
  assert.ok(parseSearch('keys yesterday today', zones, now()).error);
  assert.ok(parseSearch('', zones, now()).error);
  assert.equal(parseSearch('keys last month', zones, now()).query.label, 'keys last month');
  assert.equal(parseSearch('keys last week', zones, now()).dateLabel, 'last week');
});

test('simulator correction, exclusion, and undo affect effective data', () => {
  const sim = new Simulator();
  const original = sim.find({ label: 'phone' }).sightings.find((r) => r.kind === 'detection');
  assert.ok(original);
  sim.correctSighting(original.kind, original.id, { label: 'test wallet', zone: 'drawer' });
  const corrected = sim.find({ label: 'test wallet', zone: 'drawer' }).sightings[0];
  assert.equal(corrected.original_label, 'phone');
  assert.equal(sim.search('test wallet')[0].id, original.id);
  sim.correctSighting(original.kind, original.id, { dismissed: true });
  assert.ok(!sim.find({ label: 'phone' }).sightings.some((r) => r.id === original.id));
  assert.ok(sim.corrections()[0].dismissed);
  sim.undoCorrection(original.kind, original.id);
  assert.ok(sim.find({ label: 'phone' }).sightings.some((r) => r.id === original.id));
  assert.equal(sim.corrections().length, 0);
});

test('simulator never invents an unknown-object prediction', () => {
  const sim = new Simulator();
  assert.equal(sim.find({ label: 'unknown object' }).sightings.length, 0);
  assert.equal(sim.hotzones('unknown object').length, 0);
  assert.equal(sim.roomHotzone('unknown object', 'office'), null);
  assert.ok(sim.hotzones('phone').every((r) => r.label === 'phone'));
  assert.ok(sim.appearances({ label: 'phone' }).every((r) => r.label === 'phone'));
});

test('simulator filters dates and places before limiting', () => {
  const sim = new Simulator();
  const first = sim.find({ label: 'phone', limit: 1 }).sightings[0];
  const rows = sim.find({ label: 'phone', zone: first.zone, since: first.timestamp, limit: 1 });
  assert.equal(rows.sightings[0].zone, first.zone);
  assert.equal(sim.find({ label: 'phone', until: first.timestamp }).sightings.some((r) => r.timestamp === first.timestamp), false);
});

test('simulator hotzones have geometry and recency weights', () => {
  const sim = new Simulator();
  const rows = sim.hotzones('phone');
  assert.ok(rows.length);
  for (const row of rows) {
    assert.ok(row.zone_w > 0 && row.zone_h > 0);
    assert.ok(row.zone_x + row.zone_w <= 1 && row.zone_y + row.zone_h <= 1);
    assert.ok(row.weighted_sightings <= row.sightings);
    assert.ok(row.first_seen <= row.last_seen);
  }
});

test('simulator zones validate boundaries and retain a valid rectangle', () => {
  const sim = new Simulator();
  assert.throws(() => sim.createZone({ name: 'invalid', x: 620, y: 0, w: 50, h: 10 }));
  assert.throws(() => sim.createZone({ name: 'invalid', x: 0, y: 0, w: 0, h: 10 }));
  sim.createZone({ name: 'test shelf', x: 0, y: 0, w: 100, h: 100 });
  assert.equal(sim.zones().find(z => z.name === 'test shelf').w, 100);
  assert.throws(() => sim.createZone({ name: 'test shelf', x: 0, y: 0, w: 100, h: 100 }));
  sim.deleteZone('test shelf');
  assert.equal(sim.zones().some(z => z.name === 'test shelf'), false);
});

const api = load('../src/ambient/api.ts');
test('API normalizers preserve unique IDs, zones and safe defaults', () => {
  assert.equal(api.normalizeDetection({ id: 42, label: 'phone', timestamp: 'same' }).id, '42');
  assert.equal(api.normalizeDetection({ id: 43, label: 'phone', timestamp: 'same' }).id, '43');
  assert.equal(api.normalizeDetection({ label: 'phone', corrected_zone: 'drawer' }).zone, 'drawer');
  assert.equal(api.normalizeZone({ name: 'desk', nx1: .25, ny1: .25, nx2: .5, ny2: .5 }).w, 160);
  assert.equal(api.normalizeZone({ name: 'desk', nx1: .25, ny1: .25, nx2: .5, ny2: .5 }).h, 120);
  assert.equal(api.normalizeStats(null).total_detections, 0);
});

test('voice search recovers after start failure and detaches on unmount', () => {
  const cleanups = [];
  const instances = [];
  let fail = true;
  class Recognition {
    constructor() { instances.push(this); }
    start() { if (fail) throw new Error('mic unavailable'); }
    stop() { this.stopped = true; }
  }
  const hooks = {
    useCallback: fn => fn,
    useEffect: fn => cleanups.push(fn()),
    useRef: value => ({ current: value }),
    useState: value => [value, () => {}],
  };
  const source = readFileSync(new URL('../src/hooks/use-voice.ts', import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const context = { exports: {}, window: { SpeechRecognition: Recognition }, require: () => hooks };
  vm.runInNewContext(output, context);
  const heard = [];
  const voice = context.exports.useVoice(text => heard.push(text));
  voice.start();
  fail = false;
  voice.start();
  assert.equal(instances.length, 2);
  const result = [{ transcript: 'where is my mobile' }];
  result.isFinal = true;
  instances[1].onresult({ results: [result] });
  assert.equal(heard[0], 'where is my mobile');
  assert.equal(instances[1].stopped, true);
  cleanups[0]();
  assert.equal(instances[1].onresult, null);
  assert.equal(instances[1].onend, null);
});
