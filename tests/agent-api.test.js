const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4000 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const PIN = '2468';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-agent-api-'));
const MODEL = path.join(dir, 'model.json');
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
async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  return fn();
}

function stream(qs) {
  const ctrl = new AbortController();
  const events = [];
  const ready = fetch(`${BASE}/api/stream?${qs}`, { signal: ctrl.signal }).then(async res => {
    const reader = res.body.getReader();
    let buf = '';
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += Buffer.from(value).toString('utf8');
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const ev = /^event: (.+)$/m.exec(chunk), data = /^data: (.+)$/m.exec(chunk);
            if (ev && data) events.push({ type: ev[1], data: JSON.parse(data[1]), raw: chunk });
          }
        }
      } catch {}
    })();
  });
  return { events, ready, close: () => ctrl.abort() };
}

test.before(async () => {
  fs.copyFileSync(path.join(__dirname, '..', 'lib', 'model.json'), MODEL);
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, MODEL_PATH: MODEL, OFFICER_PIN: PIN, AGENT_TIME_SCALE: '3600', CHECKIN_MIN: '1', WISPR_API_KEY: '', GEMINI_API_KEY: '' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error('server did not start');
});

test.after(() => server && server.kill());

const MEDIUM = { transcript: 'Kujama mein ghar ke paas daraar aa gayi hai', hazards: ['crack'], peopleAtRisk: ['homes'], locality: 'Kujama', language: 'en', confidence: 0.95 };
const HIGH = { transcript: 'Pathardih mein school ke peeche daraar aur dhuan, bachche khelte hain', hazards: ['crack', 'smoke'], peopleAtRisk: ['children', 'school'], locality: 'Pathardih', language: 'hi', confidence: 0.95 };
let mediumId;

test('health shows the agent settings and the no-key fallback', async () => {
  const { body } = await req('GET', '/api/health');
  assert.strictEqual(body.agent.autopilot, true);
  assert.strictEqual(body.agent.scale, 3600);
  assert.match(body.agent.planWriter, /GEMINI_API_KEY not set/);
});

test('medium report: team proposal auto-approves and the team is assigned', async () => {
  const { status, body } = await req('POST', '/api/reports', { ...MEDIUM, clientId: 'agent-medium' });
  assert.strictEqual(status, 201);
  assert.strictEqual(body.agent.tier, 'medium');
  assert.match(body.agent.say, /nearest team/);
  mediumId = body.report.id;
  assert.strictEqual((await req('GET', '/api/approvals')).status, 401);
  const approvals = await req('GET', '/api/approvals', null, PIN);
  assert.ok(approvals.body.open.some(a => a.report_id === mediumId && a.kind === 'team'));
  const assigned = await until(async () => {
    const t = (await req('GET', `/api/reports/${mediumId}`)).body.report;
    return t.team && t;
  });
  assert.strictEqual(assigned.status, 'Team sent');
  const feed = await req('GET', '/api/agent/feed', null, PIN);
  assert.ok(feed.body.actions.some(a => a.report_id === mediumId && a.type === 'auto-approved'));
  const teams = await req('GET', '/api/teams', null, PIN);
  assert.strictEqual(teams.body.find(t => t.id === assigned.team.id).available, false);
});

test('high report: plan waits for the officer, escalates, then officer approves', async () => {
  const { body } = await req('POST', '/api/reports', { ...HIGH, clientId: 'agent-high' });
  assert.strictEqual(body.agent.tier, 'high');
  const id = body.report.id;
  const escalated = await until(async () => {
    const list = (await req('GET', '/api/approvals', null, PIN)).body.open;
    return list.find(a => a.report_id === id && a.status === 'escalated');
  });
  assert.ok(escalated, 'plan escalates when nobody handles it');
  assert.strictEqual((await req('GET', `/api/reports/${id}`)).body.report.escalated, true);
  assert.strictEqual((await req('POST', `/api/approvals/${escalated.id}`, { decision: 'approve' })).status, 401);
  const ok = await req('POST', `/api/approvals/${escalated.id}`, { decision: 'approve', note: 'go' }, PIN);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.body.status, 'approved');
  assert.ok((await req('GET', `/api/reports/${id}`)).body.report.team);
  assert.strictEqual((await req('POST', `/api/approvals/${escalated.id}`, { decision: 'approve' }, PIN)).status, 409);
});

test('public stream only gets events about its own ticket, never other transcripts', async () => {
  const pub = stream(`tickets=${mediumId}`);
  const off = stream(`role=officer&pin=${PIN}`);
  const spy = stream('role=officer&pin=wrong');
  await Promise.all([pub.ready, off.ready, spy.ready]);
  await sleep(200);
  const secret = 'SECRET Lodna basti mein gas ki badbu aur bachche bimaar';
  await req('POST', '/api/reports', { transcript: secret, hazards: ['gas'], peopleAtRisk: ['children'], locality: 'Tisra', language: 'hi', confidence: 0.9, clientId: 'agent-secret' });
  await req('PATCH', `/api/reports/${mediumId}`, { officer_note: 'Team raste mein hai' }, PIN);
  await sleep(800);
  pub.close(); off.close(); spy.close();
  for (const s of [pub, spy]) {
    assert.ok(!s.events.some(e => e.raw.includes('SECRET')), 'no other transcripts on public streams');
    assert.ok(s.events.every(e => ['report:updated', 'checkin:due', 'area:warning', 'reset'].includes(e.type)), s.events.map(e => e.type).join());
  }
  const mine = pub.events.filter(e => e.type === 'report:updated');
  assert.ok(mine.length >= 1);
  assert.ok(mine.every(e => e.data.id === mediumId && !('transcript' in e.data)));
  assert.strictEqual(spy.events.length, 0, 'wrong PIN gets nothing for a ticket it does not hold');
  assert.ok(off.events.some(e => e.type === 'report:new' && e.raw.includes('SECRET')));
  assert.ok(off.events.some(e => e.type === 'agent:action'));
  assert.ok(off.events.some(e => e.type === 'approval:new'));
});

test('resolve → closing question → resident says "nahi" → ticket reopens, team freed', async () => {
  const before = (await req('GET', `/api/reports/${mediumId}`)).body.report;
  await req('PATCH', `/api/reports/${mediumId}`, { status: 'Resolved' }, PIN);
  const teams = (await req('GET', '/api/teams', null, PIN)).body;
  assert.strictEqual(teams.find(t => t.id === before.team.id).available, true);
  const q = await req('GET', `/api/reports/${mediumId}/checkin?lang=hi`);
  assert.strictEqual(q.status, 200);
  assert.strictEqual(q.body.checkin.kind, 'closing');
  assert.match(q.body.checkin.question, /Kya ab theek hai/);
  const answer = await req('POST', `/api/reports/${mediumId}/checkin`, { text: 'nahi, abhi bhi dhuan aa raha hai', lang: 'hi' });
  assert.strictEqual(answer.body.outcome, 'notfixed');
  assert.strictEqual((await req('GET', `/api/reports/${mediumId}`)).body.report.status, 'New');
  assert.strictEqual((await req('POST', `/api/reports/${mediumId}/checkin`, { answer: 'fixed' })).status, 404, 'no question waiting any more');
  assert.strictEqual((await req('POST', `/api/reports/${mediumId}/checkin`, {})).status, 400);
});

test('officer asks now; resident answers "worse" by voice text and it escalates', async () => {
  const { body } = await req('POST', '/api/reports', { transcript: 'Kenduadih mein mitti garam hai', hazards: ['heat'], peopleAtRisk: [], locality: 'Kenduadih', language: 'hi', confidence: 0.9, clientId: 'agent-low' });
  assert.strictEqual(body.agent.tier, 'low');
  const id = body.report.id;
  assert.strictEqual((await req('POST', `/api/reports/${id}/checkin/ask`)).status, 401);
  await req('POST', `/api/reports/${id}/checkin/ask`, null, PIN);
  const q = await req('GET', `/api/reports/${id}/checkin?lang=en`);
  assert.match(q.body.checkin.question, /hotter/);
  const a = await req('POST', `/api/reports/${id}/checkin`, { text: 'haan aur garam ho gayi, badh rahi hai', lang: 'hi' });
  assert.strictEqual(a.body.outcome, 'worse');
  assert.strictEqual(a.body.report.escalated, true);
});

test('autopilot toggle needs the PIN', async () => {
  assert.strictEqual((await req('POST', '/api/agent/autopilot', { on: false })).status, 401);
  assert.strictEqual((await req('POST', '/api/agent/autopilot', { on: 'x' }, PIN)).status, 400);
  assert.strictEqual((await req('POST', '/api/agent/autopilot', { on: false }, PIN)).body.autopilot, false);
  assert.strictEqual((await req('GET', '/api/health')).body.agent.autopilot, false);
  assert.strictEqual((await req('POST', '/api/agent/autopilot', { on: true }, PIN)).body.autopilot, true);
});

test('officer corrects hazards, correction is stored, retrain reloads the model', async () => {
  const bad = await req('PUT', `/api/reports/${mediumId}/hazards`, { hazards: ['lava'] }, PIN);
  assert.strictEqual(bad.status, 400);
  const fix = await req('PUT', `/api/reports/${mediumId}/hazards`, { hazards: ['subsidence', 'crack'] }, PIN);
  assert.strictEqual(fix.status, 200);
  assert.deepStrictEqual(fix.body.report.hazards, ['subsidence', 'crack']);
  assert.strictEqual(fix.body.corrections, 1);
  const acts = (await req('GET', `/api/reports/${mediumId}/actions`, null, PIN)).body;
  assert.ok(acts.some(a => a.type === 'corrected'));
  assert.ok(acts.some(a => a.type === 'triage' && a.corrected));
  const before = fs.statSync(MODEL).mtimeMs;
  const r = await req('POST', '/api/model/retrain', null, PIN);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.corrections, 1);
  assert.ok(r.body.before.combined.total === 30 && r.body.after.combined.total === 30);
  assert.ok(fs.statSync(MODEL).mtimeMs > before, 'model file rewritten');
  assert.strictEqual(JSON.parse(fs.readFileSync(MODEL, 'utf8')).corrections, 1);
});

test('demo reset clears agent data and frees all teams', async () => {
  const reset = await req('POST', '/api/admin/reset', null, PIN);
  assert.strictEqual(reset.body.reports, 20);
  const feed = await req('GET', '/api/agent/feed', null, PIN);
  assert.strictEqual(feed.body.actions.length, 0);
  const ap = await req('GET', '/api/approvals', null, PIN);
  assert.strictEqual(ap.body.open.length + ap.body.recent.length, 0);
  assert.ok(ap.body.teams.every(t => t.available));
});
