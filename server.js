const path = require('path');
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

const SEED_FILE = path.join(__dirname, 'data', 'seed-reports.json');
const DEMO_RESET = (process.env.DEMO_RESET || 'on') !== 'off';

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist')));

const seeded = db.seed(SEED_FILE);
if (seeded) console.log(`seeded ${seeded} sample reports`);

const clients = new Set();
const PUBLIC_EVENTS = new Set(['report:updated', 'reset']);
const publicView = r => ({ id: r.id, status: r.status, officer_note: r.officer_note, updated_at: r.updated_at });
function broadcast(type, payload) {
  for (const c of clients) {
    if (!c.officer && !PUBLIC_EVENTS.has(type)) continue;
    const data = !c.officer && type === 'report:updated' ? publicView(payload) : payload;
    c.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

const alerted = new Map();
function checkHotspot(locality) {
  const alert = geo.hotspotCheck(db.list(), locality, alerted);
  if (alert) broadcast('alert', alert);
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
    demoReset: DEMO_RESET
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
    created_at: b.createdAt && !Number.isNaN(Date.parse(b.createdAt)) && Date.parse(b.createdAt) < Date.now() ? new Date(b.createdAt).toISOString() : undefined
  };
  if (!candidate.locality && candidate.lat != null) {
    const near = geo.nearestLocality(Number(candidate.lat), Number(candidate.lng));
    if (near) candidate.locality = near.name;
  }
  if (candidate.locality && candidate.lat == null) {
    const loc = lex.localitiesRaw.find(l => l.name === candidate.locality);
    if (loc) Object.assign(candidate, { lat: loc.lat, lng: loc.lng });
  }
  candidate.points = isVoiceNote ? Math.max(5, urgency.score(candidate)) : urgency.score(candidate);
  candidate.urgency = urgency.level(candidate.points);

  const dup = isVoiceNote ? null : findDuplicate(candidate, db.list());
  let report, merged = false;
  if (dup) {
    const reporters = dup.reporters + 1;
    const hazards = [...new Set([...dup.hazards, ...candidate.hazards])];
    const people = [...new Set([...dup.people_at_risk, ...candidate.peopleAtRisk])];
    const points = urgency.score({ hazards, peopleAtRisk: people, urgencyWords: candidate.urgencyWords, reporters });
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
  checkHotspot(report.locality);
  res.status(merged ? 200 : 201).json({ report, merged, confirmation: dialogue.confirmation(report.id, L) });
});

app.get('/api/reports', limits.officer, guard.officerOnly, (req, res) => res.json(db.list()));

app.get('/api/reports/:id', (req, res) => {
  const r = db.get(req.params.id.toUpperCase());
  if (!r) return bad(res, 'ticket not found', 404);
  res.json({ report: r, statusLine: dialogue.statusLine(r, langOf(req.query.lang)) });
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
  if (!db.get(id)) return bad(res, 'ticket not found', 404);
  const { status, officer_note } = req.body || {};
  if (status && !['New', 'Team sent', 'Resolved'].includes(status)) return bad(res, 'invalid status');
  const fields = {};
  if (status) fields.status = status;
  if (typeof officer_note === 'string') fields.officer_note = officer_note.slice(0, 500);
  const r = db.update(id, fields);
  broadcast('report:updated', r);
  broadcast('priority', priority.rank(db.list()));
  res.json(r);
});

app.get('/api/priority', limits.officer, guard.officerOnly, (req, res) => res.json(priority.rank(db.list())));

app.get('/api/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const client = { res, officer: req.query.role === 'officer' && guard.pinOk(req.query.pin) };
  clients.add(client);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); clients.delete(client); });
});

app.get('/officer', (req, res) => res.sendFile(path.join(__dirname, 'public', 'officer.html')));

app.listen(PORT, '0.0.0.0', () => {
  const k = providers.keys();
  console.log(`Jharia Bol running on http://localhost:${PORT}`);
  console.log(`officer PIN: ${guard.pinRequired() ? 'on' : 'off (set OFFICER_PIN to require one)'} · demo reset: ${DEMO_RESET ? 'on' : 'off'}`);
  console.log(`speech: ${k.wispr ? 'Wispr API' : 'browser (WISPR_API_KEY not set)'} · parser: ${k.gemini ? 'rules + model + Gemini' : 'rules + model (GEMINI_API_KEY not set)'}`);
});
