const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const PIN = '4321';
let server;

const req = async (method, url, body, pin) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(pin ? { 'x-officer-pin': pin } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-test-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, LAYERS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'jb-nolayers-')), OFFICER_PIN: PIN, WISPR_API_KEY: '', GEMINI_API_KEY: '' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

test.after(() => server && server.kill());

test('health works with no keys and reports seeded data', async () => {
  const { status, body } = await req('GET', '/api/health');
  assert.strictEqual(status, 200);
  assert.strictEqual(body.reports, 20);
  assert.strictEqual(body.speech, 'browser');
  assert.strictEqual(body.pinRequired, true);
});

test('with no satellite layers generated, the app says so instead of showing zeros', async () => {
  const { body } = await req('GET', '/api/layers');
  for (const n of ['lst', 'insar', 'firms', 'fire_zones']) {
    assert.strictEqual(body.layers[n].available, false);
    assert.strictEqual(body.layers[n].reason, 'Satellite layer not generated yet');
  }
  const t = await req('GET', '/api/reports/JB-0001?lang=en');
  assert.strictEqual(t.body.satellite.available, false);
  assert.strictEqual(t.body.satellite.en, 'Satellite layer not generated yet.');
});

test('home page and officer page are served', async () => {
  for (const url of ['/', '/officer', '/manifest.webmanifest', '/sw.js']) {
    assert.strictEqual((await fetch(BASE + url)).status, 200, url);
  }
});

test('full flow: parse → report → status → officer update', async () => {
  const parsed = await req('POST', '/api/parse', { text: 'Pathardih mein school ke peeche daraar aur dhuan, bachche khelte hain', lang: 'hi' });
  assert.strictEqual(parsed.status, 200);
  const p = parsed.body.parse;
  assert.deepStrictEqual(p.hazards.sort(), ['crack', 'smoke']);
  assert.strictEqual(p.locality, 'Pathardih');
  assert.strictEqual(parsed.body.followUp, null);

  const created = await req('POST', '/api/reports', { ...p, language: 'hi', clientId: 'api-test-1' });
  assert.strictEqual(created.status, 201);
  const id = created.body.report.id;
  assert.match(id, /^JB-\d{4}$/);
  assert.match(created.body.confirmation, /Ticket number J B/);

  const again = await req('POST', '/api/reports', { ...p, language: 'hi', clientId: 'api-test-1' });
  assert.strictEqual(again.body.report.id, id);
  assert.strictEqual(again.body.report.reporters, 1, 'retry with same clientId must not double count');

  const denied = await req('PATCH', `/api/reports/${id}`, { status: 'Team sent' });
  assert.strictEqual(denied.status, 401);
  const updated = await req('PATCH', `/api/reports/${id}`, { status: 'Team sent', officer_note: 'Team raste mein hai' }, PIN);
  assert.strictEqual(updated.status, 200);

  const ticket = await req('GET', `/api/reports/${id}?lang=en`);
  assert.match(ticket.body.statusLine, /team has been sent/i);
  assert.match(ticket.body.statusLine, /Team raste mein hai/);
});

test('unclear report gets a follow-up question', async () => {
  const { body } = await req('POST', '/api/parse', { text: 'yahan kuch ajeeb ho raha hai', lang: 'hi' });
  assert.ok(body.followUp);
  assert.strictEqual(body.followUp.field, 'hazard');
});

test('GPS coordinates snap to the nearest locality', async () => {
  const { body } = await req('GET', '/api/nearest?lat=23.7300&lng=86.4250');
  assert.strictEqual(body.nearest.name, 'Lodna');
  const far = await req('GET', '/api/nearest?lat=22.5&lng=88.3');
  assert.strictEqual(far.body.nearest, null);
});

test('offline-captured raw text is understood when it arrives', async () => {
  const { status, body } = await req('POST', '/api/reports', { transcript: 'Chasnala mein zameen dhans gayi ghar ke paas', hazards: [], language: 'hi', needsParse: true, clientId: 'api-test-offline' });
  assert.strictEqual(status, 201);
  assert.deepStrictEqual(body.report.hazards, ['subsidence']);
  assert.strictEqual(body.report.locality, 'Chasnala');
});

test('officer data needs the PIN; reset restores samples', async () => {
  assert.strictEqual((await req('GET', '/api/reports')).status, 401);
  assert.strictEqual((await req('GET', '/api/reports', null, '0000')).status, 401);
  const list = await req('GET', '/api/reports', null, PIN);
  assert.ok(list.body.length > 20);
  const reset = await req('POST', '/api/admin/reset', null, PIN);
  assert.strictEqual(reset.body.reports, 20);
  assert.strictEqual((await req('GET', '/api/reports', null, PIN)).body.length, 20);
});

test('bad input is rejected', async () => {
  assert.strictEqual((await req('POST', '/api/parse', { text: '' })).status, 400);
  assert.strictEqual((await req('POST', '/api/reports', { transcript: 'x' })).status, 400);
  assert.strictEqual((await req('GET', '/api/reports/JB-9999')).status, 404);
  assert.strictEqual((await req('PATCH', '/api/reports/JB-0001', { status: 'Done' }, PIN)).status, 400);
});
