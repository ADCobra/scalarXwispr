const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-sat-'));
delete process.env.MIN_RISK_LABELS;
const grid = require('../lib/grid');
const layers = require('../lib/layers');
const evidence = require('../lib/evidence');
const risk = require('../lib/risk');
const rm = require('../lib/riskmodel');
const { train } = require('../scripts/train_risk');
const db = require('../lib/db');
const { createAgent } = require('../lib/agent');

const FIX = path.join(__dirname, 'fixtures', 'layers');
const APP = path.join(__dirname, '..', 'data', 'layers');
const L = layers.load(FIX);
const EMPTY = layers.load(fs.mkdtempSync(path.join(os.tmpdir(), 'jb-nolayers-')));
const SHIPPED = layers.load(APP);
const BOKAPAHARI = { lat: 23.7392, lng: 86.4178 };
const report = extra => ({ ...BOKAPAHARI, hazards: ['subsidence', 'heat'], urgency: 'High', reporters: 1, created_at: new Date().toISOString(), ...extra });

test('grid: lat/lng maps to the right 250 m cell, outside the AOI is null', () => {
  assert.strictEqual(grid.cellOf(L.grid, BOKAPAHARI.lat, BOKAPAHARI.lng), 'r30c23');
  assert.strictEqual(grid.cellOf(L.grid, 23.67, 86.36), 'r0c0');
  assert.strictEqual(grid.cellOf(L.grid, 22.57, 88.36), null);
  const [[s, w], [n, e]] = grid.bounds(L.grid, 'r30c23');
  assert.ok(s <= BOKAPAHARI.lat && BOKAPAHARI.lat < n && w <= BOKAPAHARI.lng && BOKAPAHARI.lng < e);
  const near = grid.within(L.grid, BOKAPAHARI.lat, BOKAPAHARI.lng, 300);
  assert.deepStrictEqual(near[0], { id: 'r30c23', distance: 0 });
  assert.ok(near.every(c => c.distance <= 300));
  assert.strictEqual(L.grid.rows * L.grid.cols, 2842);
});

test('layers: fixtures load with provenance; an empty folder has none generated yet', () => {
  for (const n of layers.NAMES) {
    assert.strictEqual(L.layers[n].available, true, n);
    assert.match(L.layers[n].provenance.source, /TEST FIXTURE/);
    assert.strictEqual(EMPTY.layers[n].available, false, n);
    assert.strictEqual(EMPTY.layers[n].reason, layers.NOT_GENERATED);
  }
});

test('shipped data/layers holds only real layers with provenance; the rest say not generated yet', () => {
  for (const n of layers.NAMES) {
    const e = SHIPPED.layers[n];
    if (e.available) {
      assert.doesNotMatch(e.provenance.source, /fixture/i, n);
      assert.ok(e.provenance.scenes.every(s => s.id && s.date), n);
    } else {
      assert.strictEqual(e.reason, layers.NOT_GENERATED, n);
    }
  }
  assert.strictEqual(SHIPPED.layers.fire_zones.available, false);
});

test('InSAR threshold: only movement beyond twice the measured noise counts, never less than 10 mm/yr', () => {
  const cells = {};
  for (let i = 0; i < 40; i++) cells[`r1c${i}`] = { velocity_mm_yr: (i % 2 ? 1 : -1) * (i % 10) * 3 };
  cells.r2c1 = { velocity_mm_yr: -90 };
  const n = layers.insarNoise({ cells });
  assert.ok(n.noise_mm_yr > 10);
  assert.ok(Math.abs(n.threshold_mm_yr + 2 * n.noise_mm_yr) <= 0.2);
  assert.deepStrictEqual(layers.insarNoise({ cells: { a: { velocity_mm_yr: -23 }, b: { velocity_mm_yr: 1 } } }), { noise_mm_yr: null, threshold_mm_yr: -10 });
  assert.strictEqual(layers.insarNoise({ cells: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, { velocity_mm_yr: i % 2 ? 1 : -1 }])) }).threshold_mm_yr, -10);
  assert.strictEqual(risk.components(L, 'r20c20', null).subsidence, 0);
  assert.strictEqual(risk.components(L, 'r30c23', null).subsidence, 1);
});

test('layers: a missing layer is "not available", never zero', () => {
  assert.strictEqual(layers.cellAt(EMPTY, 'lst', BOKAPAHARI.lat, BOKAPAHARI.lng), null);
  assert.strictEqual(layers.cellsNear(EMPTY, 'insar', BOKAPAHARI.lat, BOKAPAHARI.lng, 300), null);
  assert.strictEqual(layers.nearestFirms(EMPTY, BOKAPAHARI.lat, BOKAPAHARI.lng), null);
  assert.strictEqual(layers.fireZone(EMPTY, BOKAPAHARI.lat, BOKAPAHARI.lng), null);
  const comp = risk.components(EMPTY, 'r30c23', null);
  assert.deepStrictEqual(Object.keys(comp), ['reports']);
  const ev = evidence.gather(EMPTY, report());
  assert.strictEqual(ev.items.length, 0);
  assert.strictEqual(ev.missing.length, 4);
  assert.strictEqual(evidence.boost(ev), 0);
});

test('layers: files without provenance or scene ids are rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-badlayer-'));
  fs.copyFileSync(path.join(FIX, 'grid.json'), path.join(dir, 'grid.json'));
  const lst = JSON.parse(fs.readFileSync(path.join(FIX, 'lst.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'lst.json'), JSON.stringify({ ...lst, provenance: null }));
  fs.writeFileSync(path.join(dir, 'insar.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(FIX, 'insar.json'), 'utf8')), provenance: { ...lst.provenance, scenes: [] } }));
  fs.writeFileSync(path.join(dir, 'firms.json'), '{not json');
  const B = layers.load(dir);
  assert.match(B.layers.lst.reason, /missing provenance/);
  assert.match(B.layers.insar.reason, /no scenes/);
  assert.match(B.layers.firms.reason, /could not be read/);
  assert.strictEqual(B.layers.fire_zones.reason, layers.NOT_GENERATED);
  assert.ok(layers.NAMES.every(n => !B.layers[n].available));
});

test('LST anomaly and InSAR velocity show up as evidence with scene dates', () => {
  const ev = evidence.gather(L, report());
  const heat = ev.items.find(i => i.kind === 'thermal');
  const sink = ev.items.find(i => i.kind === 'subsidence');
  assert.match(heat.text, /^Landsat: \+6 °C above area median in this cell \(2 scenes, 2026-01-01 to 2026-01-17\)$/);
  assert.match(sink.text, /^Sentinel-1: −23\.1 mm\/yr ground movement in this cell \(line of sight, 4 pairs, 2026-01-01 to 2026-02-18/);
  assert.ok(sink.value <= layers.subsidenceThreshold(L));
  assert.strictEqual(layers.subsidenceThreshold(L), -10);
  assert.ok(ev.items.every(i => i.provenance && i.fixture));
  const far = evidence.gather(L, report({ lat: 23.70, lng: 86.37 }));
  assert.strictEqual(far.items.length, 0);
  assert.strictEqual(far.missing.length, 0);
});

test('evidence: short spoken lines in hi/en/bn, "not generated yet" when layers are missing', () => {
  const ev = evidence.gather(L, report());
  const out = evidence.forResident(ev);
  assert.strictEqual(out.agree, true);
  assert.match(out.en, /^Satellite shows hot ground nearby, ground sinking nearby, fire spotted nearby\. It matches what you reported\.$/);
  assert.match(out.hi, /सैटेलाइट/);
  assert.match(out.bn, /স্যাটেলাইট/);
  const none = evidence.forResident(evidence.gather(EMPTY, report()));
  assert.strictEqual(none.available, false);
  assert.strictEqual(none.message, 'Satellite layer not generated yet');
  assert.strictEqual(none.en, 'Satellite layer not generated yet.');
  assert.strictEqual(evidence.forResident(evidence.gather(L, report({ lat: 23.70, lng: 86.37 }))).en, 'No satellite sign here in the layers we have so far.');
  assert.match(evidence.reasonText(ev), /^Residents and satellite agree \(heat \+ subsidence \+ active fire within 300 m\)$/);
});

test('priority boost uses only layers relevant to the reported hazards, capped', () => {
  assert.deepStrictEqual(evidence.WEIGHTS, { thermal: 2, subsidence: 3, firms: 2, fireZone: 1 });
  assert.strictEqual(evidence.boost(evidence.gather(L, report())), 4);
  const cracks = evidence.gather(L, report({ hazards: ['crack'] }));
  assert.strictEqual(evidence.boost(cracks), 3);
  assert.ok(cracks.items.find(i => i.kind === 'thermal' && !i.relevant));
  const gas = evidence.gather(L, report({ hazards: ['gas'] }));
  assert.strictEqual(evidence.boost(gas), 2);
  assert.strictEqual(evidence.reasonText(evidence.gather(L, report({ hazards: [] }))), null);
  const zone = evidence.gather(L, report({ lat: 23.73, lng: 86.4265, hazards: ['smoke'] }));
  assert.ok(zone.items.some(i => i.kind === 'fireZone' && /Inside known fire zone/.test(i.text)));
});

test('risk index: weights re-normalise over the layers that exist, breakdown adds to 100%', () => {
  const full = risk.indexScore({ reports: 1, subsidence: 1, heat: 1, firms: 1, fireZone: 1 });
  assert.strictEqual(full.score, 1);
  assert.strictEqual(full.breakdown.text, '35% reports, 25% subsidence, 20% heat, 10% active fire, 10% fire zone');
  const part = risk.indexScore({ reports: 0.5, heat: 1, subsidence: null });
  assert.deepStrictEqual(part.weights, { reports: 0.636, heat: 0.364 });
  assert.strictEqual(part.score, 0.682);
  assert.strictEqual(Object.values(part.breakdown.shares).reduce((a, b) => a + b, 0), 100);
  assert.strictEqual(part.breakdown.text, '53% heat, 47% reports');
  const none = risk.compute(EMPTY, [report()], { model: null });
  assert.deepStrictEqual(none.used, ['reports']);
  assert.strictEqual(none.dropped.length, 4);
  assert.strictEqual(none.top[0].breakdown, '100% reports');
  assert.strictEqual(none.top[0].satellite, false);
  const all = risk.compute(L, [report()], { model: null });
  assert.strictEqual(all.top[0].id, 'r30c23');
  assert.ok(all.top[0].satellite);
  assert.strictEqual(all.label, 'Risk index — not a trained prediction');
  assert.ok(!JSON.stringify(all).match(/will collapse/i));
  assert.match(all.top[0].text, /higher risk of ground events; inspect first/);
});

test('risk mode switches to the trained model only at MIN_RISK_LABELS events', () => {
  const model = { weights: [1, 1, 1, 1, 1], bias: -2, events: 49, auc: 0.731 };
  const a = risk.mode(model, 49);
  assert.strictEqual(a.kind, 'index');
  assert.strictEqual(a.missing, 1);
  assert.match(a.note, /needs 50 confirmed ground events; 49 so far, 1 still needed/);
  const b = risk.mode({ ...model, events: 50 }, 50);
  assert.strictEqual(b.kind, 'trained');
  assert.strictEqual(b.label, 'Trained risk model (50 events, AUC 0.73 on later data)');
  assert.strictEqual(risk.mode(null, 0).missing, 50);
  process.env.MIN_RISK_LABELS = '5';
  assert.strictEqual(risk.mode({ ...model, events: 5 }, 5).kind, 'trained');
  delete process.env.MIN_RISK_LABELS;
  const trained = risk.compute(L, [report()], { model: { ...model, events: 60 } });
  assert.match(trained.label, /^Trained risk model \(60 events/);
});

test('time-based split keeps every training row before every test row', () => {
  const rows = [];
  for (let t = 0; t < 10; t++) for (const cell of ['a', 'b']) rows.push({ t, cell, x: [t], y: t % 3 === 0 ? 1 : 0 });
  const { train: tr, test: te, cutoff } = rm.timeSplit(rows, 0.7);
  assert.strictEqual(cutoff, 7);
  assert.ok(Math.max(...tr.map(r => r.t)) < Math.min(...te.map(r => r.t)));
  assert.strictEqual(tr.length + te.length, rows.length);
});

test('logistic regression, AUC and precision/recall work on a separable fixture', () => {
  const rows = [];
  for (let i = 0; i < 40; i++) rows.push({ x: [i / 40, 0.5], y: i >= 20 ? 1 : 0 });
  const m = rm.trainLogistic(rows, { epochs: 800, lr: 1 });
  const scores = rows.map(r => rm.predict(m, r.x));
  assert.strictEqual(rm.auc(scores, rows.map(r => r.y)), 1);
  assert.ok(m.weights[0] > 0);
  const pr = rm.precisionRecall([0.9, 0.8, 0.2, 0.6], [1, 0, 0, 1]);
  assert.deepStrictEqual(pr, { precision: 2 / 3, recall: 1, threshold: 0.5 });
  assert.strictEqual(rm.auc([0.1, 0.2], [0, 0]), null);
});

test('train_risk builds a per-cell per-window dataset and evaluates on later data (synthetic test labels)', () => {
  const DAY = 864e5;
  const now = Date.parse('2026-11-30T00:00:00Z');
  const start = now - 200 * DAY;
  const reports = [], events = [];
  for (let w = 0; w < 26; w++) {
    const t = start + w * 7 * DAY;
    reports.push(report({ created_at: new Date(t).toISOString() }));
    reports.push(report({ lat: 23.70, lng: 86.37, hazards: ['smoke'], urgency: 'Low', created_at: new Date(t).toISOString() }));
    if (w % 2 === 0) events.push({ cell: 'r30c23', at: t + 3 * DAY });
  }
  const out = train({ L, reports, events, now, horizonWeeks: 2 });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.model.events, 13);
  assert.ok(out.model.train > 0 && out.model.test > 0);
  assert.ok(out.model.auc > 0.9);
  assert.deepStrictEqual(out.model.features, risk.FEATURES);
  assert.ok(Date.parse(out.model.cutoff) > start);
  const tooFew = train({ L, reports, events: events.slice(0, 1), now, horizonWeeks: 2 });
  assert.strictEqual(tooFew.ok, false);
});

test('agent proposes pre-emptive inspections only for satellite-backed cells with no team', () => {
  db.reset();
  const agent = createAgent({ db });
  const result = risk.compute(L, [report(), report({ lat: 23.7302, lng: 86.4265, hazards: ['smoke'] })], { model: null });
  const made = agent.inspect(result, new Set());
  assert.ok(made.length >= 1 && made.length <= 3);
  assert.ok(made.every(a => a.kind === 'inspect' && a.report_id.startsWith('CELL:')));
  assert.ok(made.some(a => a.plan.cell === 'r30c23'));
  assert.match(made[0].reason, /Risk index — not a trained prediction/);
  assert.match(made[0].reason, /inspect first/);
  assert.strictEqual(agent.inspect(result, new Set()).length, 0);
  db.reset();
  const busy = agent.inspect(result, new Set(['r30c23']));
  assert.ok(!busy.some(a => a.plan.cell === 'r30c23'));
  const ap = busy[0];
  const done = agent.decide(ap.id, { decision: 'approve' });
  assert.strictEqual(done.status, 'approved');
  assert.ok(db.teams().every(t => t.available));
  db.reset();
  assert.strictEqual(agent.inspect(risk.compute(EMPTY, [report()], { model: null }), new Set()).length, 0);
});
