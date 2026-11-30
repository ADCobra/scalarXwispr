const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4200 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const PIN = '1357';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-sat-api-'));
let server;

const req = async (method, url, body, pin) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(pin ? { 'x-officer-pin': pin } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

test.before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, OFFICER_PIN: PIN, LAYERS_DIR: path.join(__dirname, 'fixtures', 'layers'), RISK_MODEL_PATH: path.join(dir, 'risk-model.json'), MIN_RISK_LABELS: '', WISPR_API_KEY: '', GEMINI_API_KEY: '' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error('server did not start');
});

test.after(() => server && server.kill());

const REPORT = { transcript: 'Bokapahari mein zameen dhans rahi hai aur zameen garam hai', hazards: ['subsidence', 'heat'], peopleAtRisk: [], lat: 23.7392, lng: 86.4178, language: 'en', confidence: 0.95 };
let id;

test('GET /api/layers is public metadata with provenance; layer data needs the officer PIN', async () => {
  const { body } = await req('GET', '/api/layers');
  assert.strictEqual(body.grid.cell_m, 250);
  for (const n of ['lst', 'insar', 'firms', 'fire_zones']) {
    assert.strictEqual(body.layers[n].available, true);
    assert.match(body.layers[n].provenance.source, /TEST FIXTURE/);
    assert.ok(body.layers[n].provenance.scenes.length);
  }
  assert.strictEqual((await req('GET', '/api/layers/lst')).status, 401);
  const lst = await req('GET', '/api/layers/lst', null, PIN);
  assert.strictEqual(lst.body.cells.r30c23.thermal_anomaly, true);
  assert.strictEqual((await req('GET', '/api/layers/nope', null, PIN)).status, 404);
});

test('a report next to satellite signals gets boosted and the agent says residents and satellite agree', async () => {
  const { status, body } = await req('POST', '/api/reports', { ...REPORT, clientId: 'sat-1' });
  id = body.report.id;
  assert.ok([200, 201].includes(status));
  assert.strictEqual(body.report.urgency, 'High');
  assert.match(body.agent.reason, /Residents and satellite agree/);
  assert.strictEqual(body.satellite.agree, true);
  assert.match(body.satellite.en, /^Satellite shows/);
  assert.ok(body.satellite.hi && body.satellite.bn);
  assert.ok(!('items' in body.satellite));
  const pub = await req('GET', `/api/reports/${id}?lang=hi`);
  assert.match(pub.body.satellite.hi, /सैटेलाइट/);
  const acts = await req('GET', `/api/reports/${id}/actions`, null, PIN);
  assert.ok(acts.body.some(a => a.type === 'satellite' && /\+4 urgency points/.test(a.reason)));
});

test('officer evidence endpoint returns full detail with provenance and weights', async () => {
  assert.strictEqual((await req('GET', `/api/reports/${id}/evidence`)).status, 401);
  const { body } = await req('GET', `/api/reports/${id}/evidence`, null, PIN);
  assert.strictEqual(body.cell, 'r30c23');
  assert.strictEqual(body.radius_m, 300);
  assert.strictEqual(body.boost, 4);
  assert.ok(body.items.every(i => i.provenance && i.provenance.generated_at));
  assert.deepStrictEqual(body.missing, []);
});

test('risk endpoint is labelled as an index and says how many events a trained model needs', async () => {
  const { body } = await req('GET', '/api/risk', null, PIN);
  assert.strictEqual(body.label, 'Risk index — not a trained prediction');
  assert.strictEqual(body.mode.need, 50);
  assert.strictEqual(body.top.length, 5);
  assert.ok(body.top.some(c => c.id === 'r30c23'));
  assert.match(body.top[0].breakdown, /%/);
  assert.ok(!JSON.stringify(body).match(/will collapse/i));
});

test('ground events: only on resolved tickets, stored as labels', async () => {
  const early = await req('POST', `/api/reports/${id}/ground-event`, { type: 'collapse' }, PIN);
  assert.strictEqual(early.status, 409);
  await req('PATCH', `/api/reports/${id}`, { status: 'Resolved' }, PIN);
  assert.strictEqual((await req('POST', `/api/reports/${id}/ground-event`, { type: 'meteor' }, PIN)).status, 400);
  const ok = await req('POST', `/api/reports/${id}/ground-event`, { type: 'subsidence' }, PIN);
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.body.event.cell, 'r30c23');
  assert.strictEqual(ok.body.events, 1);
  const { body } = await req('GET', '/api/risk', null, PIN);
  assert.strictEqual(body.mode.events, 1);
  assert.strictEqual(body.mode.missing, 49);
});

test('the agent proposes a pre-emptive inspection that waits for an officer', async () => {
  let open = [];
  for (let i = 0; i < 40 && !open.length; i++) {
    open = (await req('GET', '/api/approvals', null, PIN)).body.open.filter(a => a.kind === 'inspect');
    if (!open.length) await sleep(150);
  }
  assert.ok(open.length >= 1);
  assert.ok(open.every(a => a.due_at === null && a.report === null && a.cell));
  const done = await req('POST', `/api/approvals/${open[0].id}`, { decision: 'approve' }, PIN);
  assert.strictEqual(done.body.status, 'approved');
});
