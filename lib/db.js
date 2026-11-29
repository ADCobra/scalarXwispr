const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'storage');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'jharia-bol.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS reports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE,
    transcript TEXT NOT NULL,
    language TEXT,
    hazards TEXT NOT NULL DEFAULT '[]',
    locality TEXT,
    landmark TEXT,
    lat REAL, lng REAL,
    people_at_risk TEXT NOT NULL DEFAULT '[]',
    urgency TEXT NOT NULL DEFAULT 'Low',
    points REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'New',
    officer_note TEXT,
    reporters INTEGER NOT NULL DEFAULT 1,
    extra_transcripts TEXT NOT NULL DEFAULT '[]',
    audio TEXT,
    source TEXT DEFAULT 'voice',
    client_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS submissions (
    client_id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL
  );
`);

const JSON_COLS = ['hazards', 'people_at_risk', 'extra_transcripts'];

function hydrate(row) {
  if (!row) return null;
  const r = { ...row };
  for (const c of JSON_COLS) r[c] = JSON.parse(r[c] || '[]');
  r.has_audio = !!r.audio;
  delete r.audio;
  delete r.seq;
  return r;
}

function insert(rep) {
  const now = rep.created_at || new Date().toISOString();
  const res = db.prepare(`INSERT INTO reports (transcript, language, hazards, locality, landmark, lat, lng, people_at_risk, urgency, points, status, officer_note, reporters, audio, source, client_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    rep.transcript, rep.language || 'hi', JSON.stringify(rep.hazards || []), rep.locality || null, rep.landmark || null,
    rep.lat ?? null, rep.lng ?? null, JSON.stringify(rep.peopleAtRisk || rep.people_at_risk || []), rep.urgency || 'Low',
    rep.points || 0, rep.status || 'New', rep.officer_note || null, rep.reporters || 1, rep.audio || null, rep.source || 'voice', rep.client_id || null, now, now
  );
  const id = `JB-${String(res.lastInsertRowid).padStart(4, '0')}`;
  db.prepare('UPDATE reports SET id = ? WHERE seq = ?').run(id, res.lastInsertRowid);
  return get(id);
}

function get(id) {
  return hydrate(db.prepare('SELECT * FROM reports WHERE id = ?').get(id));
}

function audio(id) {
  const row = db.prepare('SELECT audio FROM reports WHERE id = ?').get(id);
  return row && row.audio;
}

function list() {
  return db.prepare('SELECT * FROM reports ORDER BY seq DESC').all().map(hydrate);
}

function update(id, fields) {
  const allowed = ['status', 'officer_note', 'urgency', 'points', 'reporters', 'extra_transcripts', 'hazards', 'people_at_risk'];
  const sets = [], vals = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    vals.push(JSON_COLS.includes(k) ? JSON.stringify(v) : v);
  }
  if (!sets.length) return get(id);
  sets.push('updated_at = ?');
  vals.push(new Date().toISOString(), id);
  db.prepare(`UPDATE reports SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  return get(id);
}

function byClientId(cid) {
  if (!cid) return null;
  const row = db.prepare('SELECT report_id FROM submissions WHERE client_id = ?').get(cid);
  return row ? get(row.report_id) : null;
}

function recordSubmission(cid, reportId) {
  if (cid) db.prepare('INSERT OR IGNORE INTO submissions (client_id, report_id) VALUES (?, ?)').run(cid, reportId);
}

function reset() {
  db.exec("DELETE FROM reports; DELETE FROM submissions; DELETE FROM sqlite_sequence WHERE name = 'reports';");
}

function count() {
  return db.prepare('SELECT COUNT(*) AS n FROM reports').get().n;
}

function seed(file) {
  if (count() > 0 || !fs.existsSync(file)) return 0;
  const { parse } = require('./parser');
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  const now = Date.now();
  for (const it of items) {
    const p = parse(it.text);
    insert({
      ...p,
      language: it.language || (p.script === 'bn' ? 'bn' : 'hi'),
      reporters: it.reporters || 1,
      status: it.status || 'New',
      officer_note: it.note || null,
      source: 'seed',
      created_at: new Date(now - it.hoursAgo * 36e5).toISOString()
    });
  }
  return items.length;
}

module.exports = { insert, get, list, update, audio, seed, count, byClientId, recordSubmission, reset };
