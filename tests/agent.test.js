const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-agent-'));
const db = require('../lib/db');
const { decide } = require('../lib/policy');
const { nearest } = require('../lib/teams');
const { parseAnswer } = require('../lib/checkin');
const { createAgent } = require('../lib/agent');
const urgency = require('../lib/urgency');

let clock = Date.parse('2026-11-30T10:00:00Z');
const events = [];
const agent = createAgent({ db, now: () => clock, broadcast: (type, payload) => events.push({ type, payload }) });
const minutes = m => { clock += m * 60000; agent.tick(); };

function report(extra) {
  const base = { transcript: 'test', hazards: ['crack'], peopleAtRisk: [], locality: 'Kujama', lat: 23.7409, lng: 86.4012, confidence: 0.95, created_at: new Date(clock).toISOString() };
  const r = { ...base, ...extra };
  r.points = urgency.score({ hazards: r.hazards, peopleAtRisk: r.peopleAtRisk, reporters: r.reporters || 1 });
  r.urgency = urgency.level(r.points);
  return db.insert(r);
}
const openFor = id => db.approvals({ open: true, reportId: id });

test.beforeEach(() => { db.reset(); agent.reset(); events.length = 0; });

test('autonomy policy picks the right tier', () => {
  assert.strictEqual(decide({ urgency: 'Low', hazards: ['heat'], confidence: 0.9 }).tier, 'low');
  assert.strictEqual(decide({ urgency: 'Medium', hazards: ['crack'], people: ['homes'], confidence: 0.9 }).tier, 'medium');
  assert.strictEqual(decide({ urgency: 'High', hazards: ['subsidence'], confidence: 0.9 }).tier, 'high');
  assert.strictEqual(decide({ urgency: 'Low', hazards: ['heat'], people: ['children'], confidence: 0.9 }).tier, 'high', 'children always need the officer');
  assert.strictEqual(decide({ urgency: 'Medium', hazards: ['smoke'], hotspot: true, recent: 3 }).tier, 'high');
  assert.strictEqual(decide({ urgency: 'Medium', hazards: ['crack'], merged: true, reporters: 2 }).tier, 'merge');
  assert.strictEqual(decide({ urgency: 'Medium', hazards: ['crack'], confidence: 0.3 }).tier, 'review');
  assert.strictEqual(decide({ urgency: 'Medium', hazards: [] }).tier, 'review');
  const d = decide({ urgency: 'High', hazards: ['subsidence'], people: ['children'], recent: 3, hotspot: true, confidence: 0.95 });
  assert.match(d.reason, /^High: ground sinking \+ children nearby \+ 3 reports in 6h/);
  assert.ok(d.needsOfficer);
});

test('nearest free team is picked', () => {
  const t = [{ id: 'A', lat: 23.74, lng: 86.41, available: true }, { id: 'B', lat: 23.70, lng: 86.41, available: true }, { id: 'C', lat: 23.705, lng: 86.41, available: false }];
  assert.strictEqual(nearest(t, { lat: 23.703, lng: 86.41 }).id, 'B');
  assert.strictEqual(nearest(t.map(x => ({ ...x, available: false })), { lat: 23.7, lng: 86.4 }), null);
});

test('low urgency: acknowledged, check-in scheduled, no officer action', () => {
  const r = report({ hazards: ['heat'] });
  const out = agent.handle(r);
  assert.strictEqual(out.tier, 'low');
  assert.strictEqual(openFor(r.id).length, 0);
  const c = db.checkins(r.id)[0];
  assert.strictEqual(Date.parse(c.due_at) - clock, 24 * 3600e3);
  assert.ok(db.actions({ reportId: r.id }).some(a => a.type === 'acknowledge'));
});

test('merge: no officer action, resident told how many others reported', () => {
  const r = report({ reporters: 3 });
  const out = agent.handle(r, { merged: true, lang: 'en' });
  assert.strictEqual(out.tier, 'merge');
  assert.strictEqual(openFor(r.id).length, 0);
  assert.match(out.say, /2 other people reported this/);
  const two = agent.handle(report({ reporters: 2 }), { merged: true, lang: 'en' });
  assert.match(two.say, /One other person reported this/);
});

test('medium: team proposal auto-approves after 30 min, team busy until resolved', () => {
  const r = report({ peopleAtRisk: ['homes'] });
  assert.strictEqual(agent.handle(r).tier, 'medium');
  const [ap] = openFor(r.id);
  assert.strictEqual(ap.kind, 'team');
  minutes(29);
  assert.strictEqual(db.approval(ap.id).status, 'pending');
  minutes(2);
  assert.strictEqual(db.approval(ap.id).status, 'auto-approved');
  const after = db.get(r.id);
  assert.strictEqual(after.status, 'Team sent');
  assert.strictEqual(after.team.id, 'T1', 'Team Agni (Jharia Bazar) is closest to Kujama');
  assert.strictEqual(db.team('T1').available, false);
  const resolved = db.update(r.id, { status: 'Resolved' });
  agent.statusChanged(after, resolved);
  assert.strictEqual(db.team('T1').available, true);
});

test('high: plan needs approval and escalates after 15 min', () => {
  const r = report({ hazards: ['subsidence'], peopleAtRisk: ['children'] });
  assert.strictEqual(agent.handle(r).tier, 'high');
  const [ap] = openFor(r.id);
  assert.strictEqual(ap.kind, 'plan');
  assert.ok(ap.plan.steps.some(s => /barricade/i.test(s)));
  minutes(10);
  assert.strictEqual(db.approval(ap.id).status, 'pending');
  minutes(6);
  assert.strictEqual(db.approval(ap.id).status, 'escalated');
  assert.strictEqual(db.get(r.id).escalated, true);
  assert.strictEqual(db.get(r.id).team, null, 'escalation never sends a team by itself');
  assert.ok(events.some(e => e.type === 'approval:updated' && e.payload.status === 'escalated'));
  agent.decide(ap.id, { decision: 'approve' });
  assert.strictEqual(db.get(r.id).status, 'Team sent');
  assert.ok(events.some(e => e.type === 'area:warning'));
});

test('autopilot off: nothing auto-approves', () => {
  agent.setAutopilot(false);
  const r = report({ peopleAtRisk: ['homes'] });
  agent.handle(r);
  const [ap] = openFor(r.id);
  assert.strictEqual(ap.due_at, null);
  minutes(120);
  assert.strictEqual(db.approval(ap.id).status, 'pending');
  agent.setAutopilot(true);
  minutes(31);
  assert.strictEqual(db.approval(ap.id).status, 'auto-approved');
});

test('reject and edit decisions', () => {
  const a = report({ peopleAtRisk: ['homes'] });
  agent.handle(a);
  agent.decide(openFor(a.id)[0].id, { decision: 'reject', note: 'false alarm' });
  assert.strictEqual(db.get(a.id).team, null);
  const b = report({ peopleAtRisk: ['homes'], locality: 'Bhowra', lat: 23.7131, lng: 86.4167, hazards: ['gas'] });
  agent.handle(b);
  agent.decide(openFor(b.id)[0].id, { decision: 'edit', teamId: 'T4', note: 'send Rahat' });
  assert.strictEqual(db.get(b.id).team.id, 'T4');
  assert.throws(() => agent.decide(openFor(b.id)[0]?.id || 999, { decision: 'approve' }));
});

test('low confidence goes to the officer review queue', () => {
  const r = report({ confidence: 0.3 });
  assert.strictEqual(agent.handle(r).tier, 'review');
  const [ap] = openFor(r.id);
  assert.strictEqual(ap.kind, 'review');
  assert.strictEqual(ap.due_at, null);
  minutes(600);
  assert.strictEqual(db.approval(ap.id).status, 'pending', 'review items never auto-approve');
});

test('check-in outcomes: same reschedules, worse escalates, fixed closes', () => {
  const r = report({ hazards: ['crack'] });
  agent.handle(r);
  minutes(24 * 60);
  assert.match(agent.currentCheckin(r.id, 'hi').question, /Kya daraar badh rahi hai\?/);
  assert.ok(events.some(e => e.type === 'checkin:due' && e.payload.id === r.id));
  assert.strictEqual(agent.answer(r.id, { text: 'waisa hi hai' }).outcome, 'same');
  assert.strictEqual(agent.currentCheckin(r.id), null);
  minutes(24 * 60);
  assert.strictEqual(agent.answer(r.id, { text: 'haan badh rahi hai' }).outcome, 'worse');
  const worse = db.get(r.id);
  assert.strictEqual(worse.urgency, 'Medium');
  assert.strictEqual(worse.escalated, true);
  assert.strictEqual(openFor(r.id)[0].status, 'escalated');
  agent.decide(openFor(r.id)[0].id, { decision: 'approve' });
  const team = db.get(r.id).team.id;
  agent.askNow(r.id);
  assert.strictEqual(agent.answer(r.id, { answer: 'fixed' }).outcome, 'fixed');
  assert.strictEqual(db.get(r.id).status, 'Resolved');
  assert.strictEqual(db.team(team).available, true);
});

test('resolved ticket asks "Kya ab theek hai?" and "nahi" reopens it', () => {
  const r = report({ hazards: ['heat'] });
  agent.handle(r);
  const resolved = db.update(r.id, { status: 'Resolved' });
  agent.statusChanged(r, resolved);
  const q = agent.currentCheckin(r.id, 'hi');
  assert.strictEqual(q.kind, 'closing');
  assert.match(q.question, /Kya ab theek hai/);
  assert.strictEqual(agent.answer(r.id, { text: 'nahi, theek nahi hai' }).outcome, 'notfixed');
  assert.strictEqual(db.get(r.id).status, 'New');
  assert.ok(db.actions({ reportId: r.id }).some(a => a.type === 'reopen'));
  assert.ok(openFor(r.id).length >= 1, 'reopened ticket gets a new team proposal');
});

test('officer correction marks earlier agent decisions as corrected', () => {
  const r = report({ hazards: ['heat'] });
  agent.handle(r);
  const after = db.update(r.id, { hazards: ['subsidence', 'crack'], points: 9, urgency: 'High', confidence: 1 });
  agent.corrected(r, after);
  const acts = db.actions({ reportId: r.id });
  assert.ok(acts.find(a => a.type === 'acknowledge').corrected);
  assert.match(acts.find(a => a.type === 'corrected').reason, /hot ground → ground sinking \+ cracks/);
  assert.strictEqual(openFor(r.id)[0].kind, 'plan');
});

test('demo reset clears agent data and frees teams', () => {
  const r = report({ peopleAtRisk: ['homes'] });
  agent.handle(r);
  agent.decide(openFor(r.id)[0].id, { decision: 'approve' });
  agent.setAutopilot(false);
  db.addCorrection({ transcript: 'x', labels: ['gas'] });
  db.reset();
  assert.strictEqual(db.actions().length, 0);
  assert.strictEqual(db.approvals().length, 0);
  assert.strictEqual(db.checkins(r.id).length, 0);
  assert.strictEqual(db.corrections().length, 0);
  assert.ok(db.teams().every(t => t.available));
  assert.strictEqual(agent.autopilot(), true);
});

test('check-in answers understood in hi, bn, en', () => {
  for (const [t, want] of [['haan badh rahi hai', 'worse'], ['हाँ बढ़ रही है', 'worse'], ['ফাটল বাড়ছে', 'worse'], ['waisa hi hai', 'same'], ['আগের মতোই', 'same'], ['nahi badh rahi', 'same'], ['theek ho gaya', 'fixed'], ['ঠিক হয়ে গেছে', 'fixed'], ['it is the same', 'same'], ['blah', 'unclear']]) {
    assert.strictEqual(parseAnswer(t, 'progress'), want, t);
  }
  for (const [t, want] of [['haan theek hai', 'fixed'], ['yes', 'fixed'], ['नहीं', 'notfixed'], ['nahi theek nahi hai', 'notfixed']]) {
    assert.strictEqual(parseAnswer(t, 'closing'), want, t);
  }
});
