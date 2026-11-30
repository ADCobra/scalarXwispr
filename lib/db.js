const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'storage');
const DB_FILE = path.join(DATA_DIR, 'jharia-bol.db');
const TEAMS_FILE = path.join(__dirname, '..', 'data', 'teams.json');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_FILE);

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
  CREATE TABLE IF NOT EXISTS agent_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT,
    type TEXT NOT NULL,
    reason TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'auto',
    status TEXT NOT NULL DEFAULT 'done',
    approval_id INTEGER,
    corrected INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT '{}',
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    due_at TEXT,
    decided_by TEXT,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'progress',
    due_at TEXT NOT NULL,
    question TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled',
    answer TEXT,
    outcome TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT,
    transcript TEXT NOT NULL,
    old_labels TEXT NOT NULL DEFAULT '[]',
    labels TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    base TEXT,
    lat REAL, lng REAL,
    available INTEGER NOT NULL DEFAULT 1,
    report_id TEXT
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  CREATE TABLE IF NOT EXISTS ground_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL,
    type TEXT NOT NULL,
    cell TEXT,
    lat REAL, lng REAL,
    occurred_at TEXT NOT NULL,
    note TEXT,
    confirmed_by TEXT,
    created_at TEXT NOT NULL
  );
`);

const columns = new Set(db.prepare('PRAGMA table_info(reports)').all().map(c => c.name));
for (const [col, type] of [['confidence', 'REAL'], ['team_id', 'TEXT'], ['escalated', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!columns.has(col)) db.exec(`ALTER TABLE reports ADD COLUMN ${col} ${type}`);
}

const JSON_COLS = ['hazards', 'people_at_risk', 'extra_transcripts'];
const stamp = () => new Date().toISOString();

function hydrate(row) {
  if (!row) return null;
  const r = { ...row };
  for (const c of JSON_COLS) r[c] = JSON.parse(r[c] || '[]');
  r.has_audio = !!r.audio;
  r.escalated = !!r.escalated;
  r.team = r.team_id ? team(r.team_id) : null;
  delete r.audio;
  delete r.seq;
  return r;
}

function insert(rep) {
  const now = rep.created_at || stamp();
  const res = db.prepare(`INSERT INTO reports (transcript, language, hazards, locality, landmark, lat, lng, people_at_risk, urgency, points, status, officer_note, reporters, audio, source, client_id, confidence, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    rep.transcript, rep.language || 'hi', JSON.stringify(rep.hazards || []), rep.locality || null, rep.landmark || null,
    rep.lat ?? null, rep.lng ?? null, JSON.stringify(rep.peopleAtRisk || rep.people_at_risk || []), rep.urgency || 'Low',
    rep.points || 0, rep.status || 'New', rep.officer_note || null, rep.reporters || 1, rep.audio || null, rep.source || 'voice', rep.client_id || null,
    rep.confidence ?? null, now, now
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
  const allowed = ['status', 'officer_note', 'urgency', 'points', 'reporters', 'extra_transcripts', 'hazards', 'people_at_risk', 'team_id', 'escalated', 'confidence'];
  const sets = [], vals = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    vals.push(JSON_COLS.includes(k) ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v);
  }
  if (!sets.length) return get(id);
  sets.push('updated_at = ?');
  vals.push(stamp(), id);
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
  db.exec(`DELETE FROM reports; DELETE FROM submissions; DELETE FROM agent_actions; DELETE FROM approvals; DELETE FROM checkins;
    DELETE FROM corrections; DELETE FROM ground_events; DELETE FROM settings; DELETE FROM teams; DELETE FROM sqlite_sequence;`);
  seedTeams();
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

const withJson = (row, cols) => {
  if (!row) return null;
  const r = { ...row };
  for (const c of cols) r[c] = JSON.parse(r[c] || (c === 'plan' ? '{}' : '[]'));
  return r;
};
const setClause = fields => Object.keys(fields).map(k => `${k} = ?`).join(', ');

const teamRow = r => r && { ...r, available: !!r.available };

function seedTeams() {
  if (db.prepare('SELECT COUNT(*) AS n FROM teams').get().n || !fs.existsSync(TEAMS_FILE)) return;
  const ins = db.prepare('INSERT INTO teams (id, name, base, lat, lng, available) VALUES (?, ?, ?, ?, ?, ?)');
  for (const t of JSON.parse(fs.readFileSync(TEAMS_FILE, 'utf8'))) ins.run(t.id, t.name, t.base, t.lat, t.lng, t.available === false ? 0 : 1);
}

function team(id) {
  return teamRow(db.prepare('SELECT * FROM teams WHERE id = ?').get(id));
}

function teams() {
  return db.prepare('SELECT * FROM teams ORDER BY id').all().map(teamRow);
}

function setTeam(id, reportId) {
  db.prepare('UPDATE teams SET available = ?, report_id = ? WHERE id = ?').run(reportId ? 0 : 1, reportId || null, id);
  return team(id);
}

const actionRow = r => r && { ...r, corrected: !!r.corrected };

function addAction(a) {
  const res = db.prepare('INSERT INTO agent_actions (report_id, type, reason, mode, status, approval_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(a.report_id || null, a.type, a.reason, a.mode || 'auto', a.status || 'done', a.approval_id ?? null, a.created_at || stamp());
  return actionRow(db.prepare('SELECT * FROM agent_actions WHERE id = ?').get(res.lastInsertRowid));
}

function actions({ reportId, limit = 100 } = {}) {
  const rows = reportId
    ? db.prepare('SELECT * FROM agent_actions WHERE report_id = ? ORDER BY id DESC LIMIT ?').all(reportId, limit)
    : db.prepare('SELECT * FROM agent_actions ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map(actionRow);
}

function markActions(by, value, fields) {
  db.prepare(`UPDATE agent_actions SET ${setClause(fields)} WHERE ${by} = ?`).run(...Object.values(fields), value);
}

function addApproval(a) {
  const t = a.created_at || stamp();
  const res = db.prepare('INSERT INTO approvals (report_id, kind, plan, reason, status, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(a.report_id, a.kind, JSON.stringify(a.plan || {}), a.reason || null, a.status || 'pending', a.due_at || null, t, t);
  return approval(res.lastInsertRowid);
}

function approval(id) {
  return withJson(db.prepare('SELECT * FROM approvals WHERE id = ?').get(id), ['plan']);
}

function approvals({ open, reportId, limit = 50 } = {}) {
  const where = [], vals = [];
  if (open) where.push("status IN ('pending', 'escalated')");
  if (reportId) { where.push('report_id = ?'); vals.push(reportId); }
  const sql = `SELECT * FROM approvals ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return db.prepare(sql).all(...vals, limit).map(r => withJson(r, ['plan']));
}

function updateApproval(id, fields) {
  const vals = Object.entries(fields).map(([k, v]) => (k === 'plan' ? JSON.stringify(v) : v));
  db.prepare(`UPDATE approvals SET ${setClause(fields)}, updated_at = ? WHERE id = ?`).run(...vals, stamp(), id);
  return approval(id);
}

function dueApprovals(at) {
  return db.prepare("SELECT * FROM approvals WHERE status = 'pending' AND due_at IS NOT NULL AND due_at <= ? ORDER BY id").all(at).map(r => withJson(r, ['plan']));
}

function addCheckin(c) {
  const res = db.prepare('INSERT INTO checkins (report_id, kind, due_at, question, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(c.report_id, c.kind || 'progress', c.due_at, c.question || null, c.status || 'scheduled', c.created_at || stamp());
  return checkin(res.lastInsertRowid);
}

function checkin(id) {
  return db.prepare('SELECT * FROM checkins WHERE id = ?').get(id) || null;
}

function checkins(reportId) {
  return db.prepare('SELECT * FROM checkins WHERE report_id = ? ORDER BY id DESC').all(reportId);
}

function openCheckin(reportId) {
  return db.prepare("SELECT * FROM checkins WHERE report_id = ? AND status = 'due' ORDER BY id DESC LIMIT 1").get(reportId) || null;
}

function dueCheckins(at) {
  return db.prepare("SELECT * FROM checkins WHERE status = 'scheduled' AND due_at <= ? ORDER BY id").all(at);
}

function updateCheckin(id, fields) {
  db.prepare(`UPDATE checkins SET ${setClause(fields)} WHERE id = ?`).run(...Object.values(fields), id);
  return checkin(id);
}

function cancelCheckins(reportId) {
  db.prepare("UPDATE checkins SET status = 'cancelled' WHERE report_id = ? AND status IN ('scheduled', 'due')").run(reportId);
}

function addCorrection(c) {
  const res = db.prepare('INSERT INTO corrections (report_id, transcript, old_labels, labels, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(c.report_id || null, c.transcript, JSON.stringify(c.old_labels || []), JSON.stringify(c.labels || []), stamp());
  return withJson(db.prepare('SELECT * FROM corrections WHERE id = ?').get(res.lastInsertRowid), ['old_labels', 'labels']);
}

function corrections() {
  return db.prepare('SELECT * FROM corrections ORDER BY id').all().map(r => withJson(r, ['old_labels', 'labels']));
}

function setting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

function addGroundEvent(e) {
  const res = db.prepare('INSERT INTO ground_events (report_id, type, cell, lat, lng, occurred_at, note, confirmed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.report_id, e.type, e.cell || null, e.lat ?? null, e.lng ?? null, e.occurred_at, e.note || null, e.confirmed_by || 'officer', stamp());
  return db.prepare('SELECT * FROM ground_events WHERE id = ?').get(res.lastInsertRowid);
}

function groundEvents(reportId) {
  return reportId
    ? db.prepare('SELECT * FROM ground_events WHERE report_id = ? ORDER BY id').all(reportId)
    : db.prepare('SELECT * FROM ground_events ORDER BY occurred_at').all();
}

seedTeams();

module.exports = {
  insert, get, list, update, audio, seed, count, byClientId, recordSubmission, reset,
  team, teams, setTeam,
  addAction, actions, markActions,
  addApproval, approval, approvals, updateApproval, dueApprovals,
  addCheckin, checkin, checkins, openCheckin, dueCheckins, updateCheckin, cancelCheckins,
  addCorrection, corrections, addGroundEvent, groundEvents, setting, setSetting,
  DATA_DIR, DB_FILE
};
