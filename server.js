const path = require('path');
const { spawn } = require('child_process');
const express = require('express');
const db = require('./lib/db');
const { parse, merge } = require('./lib/parser');
const intents = require('./lib/intents');
const dialogue = require('./lib/dialogue');
const priority = require('./lib/priority');
const { findDuplicate } = require('./lib/dedupe');
const providers = require('./lib/providers');
const lex = require('./lib/lexicon');
const urgency = require('./lib/urgency');
const geo = require('./lib/geo');
const guard = require('./lib/guard');
const classifier = require('./lib/classifier');
const { createAgent } = require('./lib/agent');
const layers = require('./lib/layers');
const evidence = require('./lib/evidence');
const risk = require('./lib/risk');
const grid = require('./lib/grid');
const { evaluate } = require('./scripts/eval');

const SEED_FILE = path.join(__dirname, 'data', 'seed-reports.json');
const DEMO_RESET = (process.env.DEMO_RESET || 'on') !== 'off';
const num = (v, fallback) => (Number(v) > 0 ? Number(v) : fallback);
const AGENT = {
  scale: num(process.env.AGENT_TIME_SCALE, 1),
  autoApproveMin: num(process.env.AUTO_APPROVE_MIN, 30),
  escalateMin: num(process.env.ESCALATE_MIN, 15),
  checkinMin: num(process.env.CHECKIN_MIN, 1440)
};

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist')));

let LAYERS = layers.load();
const layerLine = () => layers.NAMES.map(n => `${n} ${LAYERS.layers[n].available ? 'ready' : 'not generated yet'}`).join(' · ');

const seeded = db.seed(SEED_FILE);
if (seeded) console.log(`seeded ${seeded} sample reports`);

const clients = new Set();
const TICKET_EVENTS = new Set(['report:updated', 'checkin:due']);
const publicView = r => ({ id: r.id, status: r.status, officer_note: r.officer_note, team: r.team && r.team.name, escalated: r.escalated, updated_at: r.updated_at });
const PUBLIC_VIEW = {
  'report:updated': publicView,
  'checkin:due': c => ({ id: c.id, kind: c.kind, question: c.question }),
  'area:warning': w => ({ locality: w.locality, text: w.text, at: w.at }),
  reset: x => x
};

function canSee(client, type, scope) {
  if (client.officer || type === 'reset') return true;
  if (TICKET_EVENTS.has(type)) return client.tickets.has(scope.ticket);
  if (type === 'area:warning') {
    return [...client.tickets].some(id => {
      if (id === scope.exclude) return false;
      const r = db.get(id);
      return r && r.status !== 'Resolved' && r.locality === scope.locality;
    });
  }
  return false;
}

function broadcast(type, payload, scope) {
  const where = scope || (type === 'report:updated' ? { ticket: payload.id } : {});
  for (const c of clients) {
    if (!canSee(c, type, where)) continue;
    const data = c.officer ? payload : PUBLIC_VIEW[type](payload);
    c.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

const agent = createAgent({ db, broadcast, ...AGENT, writePlan: providers.geminiPlan });
setInterval(() => {
  try { agent.tick(); } catch (e) { console.error('agent tick failed:', e.message); }
}, 1000);

const WEIGHT_TEXT = `thermal ${evidence.WEIGHTS.thermal}, subsidence ${evidence.WEIGHTS.subsidence}, FIRMS ${evidence.WEIGHTS.firms}, fire zone ${evidence.WEIGHTS.fireZone}, max ${evidence.MAX_BOOST}, within ${evidence.RADIUS_M} m`;
const riskNow = () => risk.compute(LAYERS, db.list(), { events: eventsForRisk() });
const eventsForRisk = () => db.groundEvents().map(e => ({ ...e, at: Date.parse(e.occurred_at) }));
function busyCells() {
  const planned = new Set(db.approvals({ open: true }).map(a => a.report_id));
  return new Set(db.list().filter(r => r.status !== 'Resolved' && (r.team_id || planned.has(r.id))).map(r => grid.cellOf(LAYERS.grid, r.lat, r.lng)).filter(Boolean));
}
function checkInspections() {
  if (!layers.NAMES.some(n => LAYERS.layers[n].available)) return;
  try { agent.inspect(riskNow(), busyCells()); } catch (e) { console.error('inspection check failed:', e.message); }
}
setInterval(checkInspections, 60000);
setTimeout(checkInspections, 2000);

const alerted = new Map();
function checkHotspot(report) {
  const alert = geo.hotspotCheck(db.list(), report.locality, alerted);
  if (!alert) return;
  broadcast('alert', alert);
  agent.warnArea(report, `hotspot, ${alert.reports} reports in ${alert.hours}h`);
}

const limits = {
  report: guard.rateLimit({ windowMs: 10 * 60e3, max: 30, name: 'report' }),
  parse: guard.rateLimit({ windowMs: 60e3, max: 60, name: 'parse' }),
  audio: guard.rateLimit({ windowMs: 60e3, max: 20, name: 'transcription' }),
  officer: guard.rateLimit({ windowMs: 60e3, max: 120, name: 'officer' })
};

const LANGS = ['hi', 'en', 'bn'];
const langOf = l => (LANGS.includes(l) ? l : 'hi');
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

app.get('/api/health', (req, res) => {
  const k = providers.keys();
  res.json({
    ok: true,
    reports: db.count(),
    keys: k,
    speech: k.wispr ? 'wispr' : 'browser',
    parser: k.gemini ? 'rules + model + gemini' : 'rules + model (offline)',
    pinRequired: guard.pinRequired(),
    demoReset: DEMO_RESET,
    layers: Object.fromEntries(layers.NAMES.map(n => [n, LAYERS.layers[n].available])),
    agent: { autopilot: agent.autopilot(), planWriter: k.gemini ? 'gemini' : 'template (GEMINI_API_KEY not set)', ...agent.config }
  });
});

app.get('/api/localities', (req, res) => res.json(lex.localitiesRaw.map(({ name, lat, lng }) => ({ name, lat, lng }))));

app.get('/api/nearest', (req, res) => {
  const near = geo.nearestLocality(Number(req.query.lat), Number(req.query.lng));
  res.json({ nearest: near });
});

app.post('/api/officer/check', limits.officer, guard.officerOnly, (req, res) => res.json({ ok: true }));

app.post('/api/admin/reset', limits.officer, guard.officerOnly, (req, res) => {
  if (!DEMO_RESET) return bad(res, 'Demo reset is turned off (DEMO_RESET=off)', 403);
  db.reset();
  const n = db.seed(SEED_FILE);
  alerted.clear();
  agent.reset();
  broadcast('reset', { reports: n });
  res.json({ ok: true, reports: n });
});

app.post('/api/parse', limits.parse, async (req, res) => {
  const { text, lang, previous, lat, lng } = req.body || {};
  if (!text || !String(text).trim()) return bad(res, 'text is required');
  const L = langOf(lang);
  let p = previous && previous.transcript ? merge(previous, text) : parse(text, { hasCoords: lat != null });
  if (previous && !p.locality && previous.locality) Object.assign(p, { locality: previous.locality, lat: previous.lat, lng: previous.lng });
  if (lat != null && lng != null && !p.locality) {
    const near = geo.nearestLocality(Number(lat), Number(lng));
    Object.assign(p, { lat, lng }, near ? { locality: near.name, nearestDistance: near.distance } : {});
    p.missing = p.missing.filter(m => m !== 'place');
  }
  if (providers.keys().gemini && (p.needsClarification || p.uncertain.length)) {
    const g = await providers.geminiRefine(p.transcript);
    if (g && g.hazards.length) {
      p.hazards = [...new Set([...p.hazards, ...g.hazards])];
      p.peopleAtRisk = [...new Set([...p.peopleAtRisk, ...g.peopleAtRisk.filter(x => x in dialogue.NAMES.en)])];
      p.missing = p.missing.filter(m => m !== 'hazard');
      p.confidence = Math.max(p.confidence, 0.75);
      p.points = urgency.score({ hazards: p.hazards, peopleAtRisk: p.peopleAtRisk, urgencyWords: p.urgencyWords });
      p.urgency = urgency.level(p.points);
      p.refinedBy = 'gemini';
    }
  }
  p.needsClarification = p.missing.length > 0 || (p.hazards.length > 0 && p.confidence < 0.55);
  res.json({ parse: p, readBack: dialogue.readBack(p, L), followUp: dialogue.followUp(p, L) });
});

app.post('/api/intent', limits.parse, (req, res) => {
  const { text } = req.body || {};
  res.json(intents.detect(text || ''));
});

app.post('/api/transcribe', limits.audio, async (req, res) => {
  const { audio, lang } = req.body || {};
  if (!audio) return bad(res, 'audio is required');
  try {
    res.json(await providers.wisprTranscribe(audio, lang || 'hi'));
  } catch (e) {
    if (e.code === 'NO_KEY') return res.status(501).json({ error: 'Wispr key not set', fallback: 'browser' });
    res.status(502).json({ error: e.message, fallback: 'browser' });
  }
});

const confidenceOf = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(1, Number(v))));

app.post('/api/reports', limits.report, (req, res) => {
  const b = req.body || {};
  const L = langOf(b.language);
  const existing = db.byClientId(b.clientId);
  if (existing) return res.json({ report: existing, merged: false, duplicate: true, confirmation: dialogue.confirmation(existing.id, L) });

  const isVoiceNote = b.source === 'voice-note';
  if (b.needsParse && b.transcript) {
    const p = parse(b.transcript, { hasCoords: b.lat != null });
    b.hazards = p.hazards;
    b.peopleAtRisk = p.peopleAtRisk;
    b.urgencyWords = p.urgencyWords;
    b.landmark = b.landmark || p.landmark;
    b.confidence = p.confidence;
    if (!b.locality && p.locality) Object.assign(b, { locality: p.locality, lat: p.lat, lng: p.lng });
    b.source = 'voice-offline';
  }
  if (!isVoiceNote && (!b.transcript || !Array.isArray(b.hazards))) return bad(res, 'transcript and hazards are required');
  if (isVoiceNote && (!b.audio || b.lat == null)) return bad(res, 'voice notes need audio and a map location');
  if (isVoiceNote && b.audio.length > 8e6) return bad(res, 'voice note too long', 413);

  const candidate = {
    transcript: isVoiceNote ? (b.transcript || '[Voice note — listen to audio]') : String(b.transcript).slice(0, 2000),
    language: b.language || 'hi',
    hazards: (Array.isArray(b.hazards) ? b.hazards : []).filter(h => h in urgency.HAZARD_POINTS),
    locality: b.locality || null,
    landmark: b.landmark || null,
    lat: b.lat ?? null,
    lng: b.lng ?? null,
    peopleAtRisk: Array.isArray(b.peopleAtRisk) ? b.peopleAtRisk : [],
    urgencyWords: b.urgencyWords || 0,
    audio: isVoiceNote ? b.audio : null,
    source: b.source || 'voice',
    client_id: b.clientId || null,
    confidence: confidenceOf(b.confidence),
    created_at: b.createdAt && !Number.isNaN(Date.parse(b.createdAt)) && Date.parse(b.createdAt) < Date.now() ? new Date(b.createdAt).toISOString() : undefined
  };
  if (candidate.confidence == null && candidate.hazards.length && b.transcript) candidate.confidence = parse(String(b.transcript)).confidence;
  if (!candidate.locality && candidate.lat != null) {
    const near = geo.nearestLocality(Number(candidate.lat), Number(candidate.lng));
    if (near) candidate.locality = near.name;
  }
  if (candidate.locality && candidate.lat == null) {
    const loc = lex.localitiesRaw.find(l => l.name === candidate.locality);
    if (loc) Object.assign(candidate, { lat: loc.lat, lng: loc.lng });
  }
  const ev = evidence.gather(LAYERS, candidate);
  const boost = evidence.boost(ev);
  candidate.points = (isVoiceNote ? Math.max(5, urgency.score(candidate)) : urgency.score(candidate)) + boost;
  candidate.urgency = urgency.level(candidate.points);

  const dup = isVoiceNote ? null : findDuplicate(candidate, db.list());
  let report, merged = false;
  if (dup) {
    const reporters = dup.reporters + 1;
    const hazards = [...new Set([...dup.hazards, ...candidate.hazards])];
    const people = [...new Set([...dup.people_at_risk, ...candidate.peopleAtRisk])];
    const points = urgency.score({ hazards, peopleAtRisk: people, urgencyWords: candidate.urgencyWords, reporters }) + boost;
    const lvl = urgency.WEIGHT[urgency.level(points)] > urgency.WEIGHT[dup.urgency] ? urgency.level(points) : dup.urgency;
    report = db.update(dup.id, {
      reporters, hazards, people_at_risk: people, points, urgency: lvl,
      extra_transcripts: [...dup.extra_transcripts, { text: candidate.transcript, at: new Date().toISOString() }]
    });
    merged = true;
    broadcast('report:updated', report);
  } else {
    report = db.insert(candidate);
    broadcast('report:new', report);
  }
  db.recordSubmission(b.clientId, report.id);
  broadcast('priority', priority.rank(db.list()));
  checkHotspot(report);
  const decision = agent.handle(report, { merged, lang: L, satellite: evidence.reasonText(ev), boost, weights: WEIGHT_TEXT });
  report = db.get(report.id);
  res.status(merged ? 200 : 201).json({ report, merged, others: report.reporters - 1, confirmation: dialogue.confirmation(report.id, L), agent: decision, satellite: evidence.forResident(ev) });
});

app.get('/api/reports', limits.officer, guard.officerOnly, (req, res) => res.json(db.list()));

app.get('/api/reports/:id', (req, res) => {
  const r = db.get(req.params.id.toUpperCase());
  if (!r) return bad(res, 'ticket not found', 404);
  res.json({ report: r, statusLine: dialogue.statusLine(r, langOf(req.query.lang)), satellite: evidence.forResident(evidence.gather(LAYERS, r)) });
});

app.get('/api/reports/:id/evidence', limits.officer, guard.officerOnly, (req, res) => {
  const r = db.get(req.params.id.toUpperCase());
  if (!r) return bad(res, 'ticket not found', 404);
  res.json({ ...evidence.forOfficer(LAYERS, evidence.gather(LAYERS, r)), cell: grid.cellOf(LAYERS.grid, r.lat, r.lng), groundEvents: db.groundEvents(r.id) });
});

const EVENT_TYPES = ['collapse', 'subsidence', 'fire'];
app.post('/api/reports/:id/ground-event', limits.officer, guard.officerOnly, (req, res) => {
  const r = db.get(req.params.id.toUpperCase());
  if (!r) return bad(res, 'ticket not found', 404);
  if (r.status !== 'Resolved') return bad(res, 'confirm ground events only on resolved tickets', 409);
  const { type, note, occurredAt } = req.body || {};
  if (!EVENT_TYPES.includes(type)) return bad(res, `type must be one of ${EVENT_TYPES.join(', ')}`);
  if (r.lat == null) return bad(res, 'ticket has no location', 409);
  const at = occurredAt && !Number.isNaN(Date.parse(occurredAt)) && Date.parse(occurredAt) <= Date.now() ? new Date(occurredAt).toISOString() : r.created_at;
  const e = db.addGroundEvent({ report_id: r.id, type, cell: grid.cellOf(LAYERS.grid, r.lat, r.lng), lat: r.lat, lng: r.lng, occurred_at: at, note: typeof note === 'string' ? note.slice(0, 300) : null });
  const total = db.groundEvents().length;
  const a = db.addAction({ report_id: r.id, type: 'ground-event', reason: `Officer confirmed a ground event (${type}) in ${e.cell || 'a spot outside the satellite grid'}. Labelled events: ${total} of ${risk.minLabels()} needed for a trained risk model`, created_at: new Date().toISOString() });
  broadcast('agent:action', a);
  res.status(201).json({ event: e, events: total, need: risk.minLabels() });
});

app.get('/api/layers', (req, res) => {
  res.json({ grid: LAYERS.grid, layers: layers.publicMeta(LAYERS), notGenerated: layers.NOT_GENERATED });
});

app.get('/api/layers/:name', limits.officer, guard.officerOnly, (req, res) => {
  const name = req.params.name;
  if (name === 'grid') return res.json(LAYERS.grid);
  if (!layers.NAMES.includes(name)) return bad(res, 'unknown layer', 404);
  const e = LAYERS.layers[name];
  if (!e.available) return res.status(404).json({ error: e.reason, available: false, name });
  res.json(e.data);
});

app.post('/api/layers/reload', limits.officer, guard.officerOnly, (req, res) => {
  LAYERS = layers.load();
  checkInspections();
  res.json({ layers: layers.publicMeta(LAYERS) });
});

app.get('/api/risk', limits.officer, guard.officerOnly, (req, res) => {
  const out = riskNow();
  res.json({ ...out, cells: out.cells.slice(0, 600), totalCells: out.cells.length });
});

app.get('/api/reports/:id/audio', limits.officer, guard.officerOnly, (req, res) => {
  const a = db.audio(req.params.id.toUpperCase());
  if (!a) return bad(res, 'no audio', 404);
  const m = /^data:([^;]+);base64,(.*)$/.exec(a);
  if (!m) return bad(res, 'bad audio', 500);
  res.type(m[1]).send(Buffer.from(m[2], 'base64'));
});

app.patch('/api/reports/:id', limits.officer, guard.officerOnly, (req, res) => {
  const id = req.params.id.toUpperCase();
  const before = db.get(id);
  if (!before) return bad(res, 'ticket not found', 404);
  const { status, officer_note } = req.body || {};
  if (status && !['New', 'Team sent', 'Resolved'].includes(status)) return bad(res, 'invalid status');
  const fields = {};
  if (status) fields.status = status;
  if (typeof officer_note === 'string') fields.officer_note = officer_note.slice(0, 500);
  db.update(id, fields);
  agent.statusChanged(before, db.get(id));
  const r = db.get(id);
  broadcast('report:updated', r);
  broadcast('priority', priority.rank(db.list()));
  res.json(r);
});

app.put('/api/reports/:id/hazards', limits.officer, guard.officerOnly, (req, res) => {
  const id = req.params.id.toUpperCase();
  const before = db.get(id);
  if (!before) return bad(res, 'ticket not found', 404);
  const list = req.body && req.body.hazards;
  if (!Array.isArray(list) || list.some(h => !(h in urgency.HAZARD_POINTS))) return bad(res, 'hazards must be a list of known hazards');
  const hazards = [...new Set(list)];
  const fromText = !(before.has_audio && before.transcript.startsWith('['));
  const correction = fromText ? db.addCorrection({ report_id: id, transcript: before.transcript, old_labels: before.hazards, labels: hazards }) : null;
  const points = urgency.score({ hazards, peopleAtRisk: before.people_at_risk, reporters: before.reporters });
  db.update(id, { hazards, points, urgency: urgency.level(points), confidence: 1 });
  agent.corrected(before, db.get(id));
  const r = db.get(id);
  broadcast('report:updated', r);
  broadcast('priority', priority.rank(db.list()));
  res.json({ report: r, correction, corrections: db.corrections().length });
});

app.get('/api/reports/:id/actions', limits.officer, guard.officerOnly, (req, res) => {
  res.json(db.actions({ reportId: req.params.id.toUpperCase(), limit: 50 }));
});

app.get('/api/reports/:id/checkin', limits.parse, (req, res) => {
  const id = req.params.id.toUpperCase();
  if (!db.get(id)) return bad(res, 'ticket not found', 404);
  res.json({ checkin: agent.currentCheckin(id, langOf(req.query.lang)) });
});

app.post('/api/reports/:id/checkin', limits.parse, (req, res) => {
  const id = req.params.id.toUpperCase();
  const { text, answer, lang } = req.body || {};
  if (!db.get(id)) return bad(res, 'ticket not found', 404);
  if (!text && !answer) return bad(res, 'text or answer is required');
  const out = agent.answer(id, { text, answer, lang: langOf(lang) });
  if (!out) return bad(res, 'no question is waiting for this ticket', 404);
  broadcast('priority', priority.rank(db.list()));
  res.json({ outcome: out.outcome, say: out.say, report: out.report && publicView(out.report) });
});

app.post('/api/reports/:id/checkin/ask', limits.officer, guard.officerOnly, (req, res) => {
  const c = agent.askNow(req.params.id.toUpperCase());
  if (!c) return bad(res, 'ticket not found', 404);
  res.json({ checkin: c });
});

app.get('/api/priority', limits.officer, guard.officerOnly, (req, res) => res.json(priority.rank(db.list())));

app.get('/api/agent/feed', limits.officer, guard.officerOnly, (req, res) => {
  res.json({ serverNow: new Date().toISOString(), autopilot: agent.autopilot(), actions: db.actions({ limit: 80 }) });
});

app.get('/api/approvals', limits.officer, guard.officerOnly, (req, res) => {
  res.json({
    serverNow: new Date().toISOString(),
    autopilot: agent.autopilot(),
    open: db.approvals({ open: true }).map(agent.view),
    recent: db.approvals({ limit: 30 }).filter(a => !['pending', 'escalated'].includes(a.status)).slice(0, 10).map(agent.view),
    teams: db.teams()
  });
});

app.post('/api/approvals/:id', limits.officer, guard.officerOnly, (req, res) => {
  const { decision, note, teamId } = req.body || {};
  try {
    const out = agent.decide(req.params.id, { decision, note: typeof note === 'string' && note.trim() ? note.slice(0, 300) : undefined, teamId });
    broadcast('priority', priority.rank(db.list()));
    res.json(out);
  } catch (e) {
    bad(res, e.message, e.status || 500);
  }
});

app.post('/api/agent/autopilot', limits.officer, guard.officerOnly, (req, res) => {
  const on = req.body && req.body.on;
  if (typeof on !== 'boolean') return bad(res, 'on must be true or false');
  res.json({ autopilot: agent.setAutopilot(on) });
});

app.get('/api/teams', limits.officer, guard.officerOnly, (req, res) => res.json(db.teams()));

let training = false;
function runTraining() {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'scripts', 'train.js')], { env: process.env });
    let log = '';
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    child.on('error', e => resolve({ code: 1, log: e.message }));
    child.on('close', code => resolve({ code, log }));
  });
}

app.post('/api/model/retrain', limits.officer, guard.officerOnly, async (req, res) => {
  if (training) return bad(res, 'Training is already running', 409);
  training = true;
  try {
    const started = Date.now();
    const before = evaluate({ quiet: true });
    const { code, log } = await runTraining();
    if (code !== 0) return res.status(500).json({ error: 'training failed', log: log.slice(-600) });
    const model = classifier.reload();
    const after = evaluate({ quiet: true });
    const corrections = model.corrections || 0;
    const action = db.addAction({
      type: 'retrain',
      reason: `Model retrained on ${model.trainedOn} sentences incl. ${corrections} officer corrections; eval ${before.combined.exact}/${before.combined.total} → ${after.combined.exact}/${after.combined.total} (model alone ${before.modelOnly.exact} → ${after.modelOnly.exact})`
    });
    broadcast('agent:action', action);
    res.json({ before, after, corrections, trainedOn: model.trainedOn, ms: Date.now() - started, log: log.trim() });
  } finally {
    training = false;
  }
});

app.get('/api/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const tickets = String(req.query.tickets || '').toUpperCase().split(',').map(x => x.trim()).filter(x => /^JB-\d{4,6}$/.test(x)).slice(0, 20);
  const client = { res, officer: req.query.role === 'officer' && guard.pinOk(req.query.pin), tickets: new Set(tickets) };
  clients.add(client);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); clients.delete(client); });
});

app.get('/officer', (req, res) => res.sendFile(path.join(__dirname, 'public', 'officer.html')));
app.get('/how', (req, res) => res.sendFile(path.join(__dirname, 'public', 'how.html')));

app.listen(PORT, '0.0.0.0', () => {
  const k = providers.keys();
  console.log(`Jharia Bol running on http://localhost:${PORT}`);
  console.log(`officer PIN: ${guard.pinRequired() ? 'on' : 'off (set OFFICER_PIN to require one)'} · demo reset: ${DEMO_RESET ? 'on' : 'off'}`);
  console.log(`speech: ${k.wispr ? 'Wispr API' : 'browser (WISPR_API_KEY not set)'} · parser: ${k.gemini ? 'rules + model + Gemini' : 'rules + model (GEMINI_API_KEY not set)'}`);
  console.log(`satellite layers: ${layerLine()}`);
  console.log(`agent: autopilot ${agent.autopilot() ? 'on' : 'off'} · auto-approve ${AGENT.autoApproveMin} min · escalate ${AGENT.escalateMin} min · check-in ${AGENT.checkinMin} min · time x${AGENT.scale} · plans by ${k.gemini ? 'Gemini' : 'template (GEMINI_API_KEY not set)'}`);
});
