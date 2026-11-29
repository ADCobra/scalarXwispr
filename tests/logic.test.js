const test = require('node:test');
const assert = require('node:assert');
const { detect } = require('../lib/intents');
const { rank } = require('../lib/priority');
const { findDuplicate } = require('../lib/dedupe');
const dialogue = require('../lib/dialogue');

test('yes / no intents in three languages', () => {
  for (const t of ['haan', 'haan sahi hai', 'ji bilkul', 'theek hai', 'yes correct', 'হ্যাঁ', 'हाँ सही है']) assert.strictEqual(detect(t).intent, 'yes', t);
  for (const t of ['nahi', 'nahi galat hai', 'ji nahi', 'no', 'dobara', 'नहीं', 'না']) assert.strictEqual(detect(t).intent, 'no', t);
});

test('status intent pulls the ticket number', () => {
  assert.deepStrictEqual(detect('JB 42 ka kya hua'), { intent: 'status', ticket: 'JB-0042' });
  assert.deepStrictEqual(detect('जेबी 7 का क्या हुआ'), { intent: 'status', ticket: 'JB-0007' });
  assert.deepStrictEqual(detect('ticket ek do ka status'), { intent: 'status', ticket: 'JB-0012' });
  assert.strictEqual(detect('mausam kaisa hai').intent, 'unknown');
});

const now = Date.parse('2026-11-29T12:00:00Z');
const r = (id, locality, urgency, hoursAgo, extra = {}) => ({
  id, locality, urgency, lat: 23.74, lng: 86.41, hazards: ['crack'], people_at_risk: [], reporters: 1,
  status: 'New', landmark: null, created_at: new Date(now - hoursAgo * 36e5).toISOString(), ...extra
});

test('priority ranks repeated, recent, urgent areas first and skips resolved', () => {
  const list = rank([
    r('JB-1', 'Bokapahari', 'High', 2), r('JB-2', 'Bokapahari', 'Medium', 5), r('JB-3', 'Bokapahari', 'High', 8),
    r('JB-4', 'Lodna', 'High', 60), r('JB-5', 'Kujama', 'Low', 1), r('JB-6', 'Tisra', 'High', 1, { status: 'Resolved' })
  ], now);
  assert.strictEqual(list[0].locality, 'Bokapahari');
  assert.ok(list[0].hotspot);
  assert.ok(!list.some(x => x.locality === 'Tisra'));
  assert.ok(list.findIndex(x => x.locality === 'Lodna') > 0);
});

test('duplicate detection merges same area and hazard, not different hazards', () => {
  const existing = [r('JB-1', 'Bokapahari', 'High', 3, { landmark: 'school ke peeche' })];
  assert.strictEqual(findDuplicate({ hazards: ['crack', 'smoke'], locality: 'Bokapahari', landmark: 'school' }, existing, now).id, 'JB-1');
  assert.strictEqual(findDuplicate({ hazards: ['gas'], locality: 'Bokapahari' }, existing, now), null);
  assert.strictEqual(findDuplicate({ hazards: ['crack'], locality: 'Lodna' }, existing, now), null);
  assert.strictEqual(findDuplicate({ hazards: ['crack'], locality: 'Bokapahari' }, [r('JB-9', 'Bokapahari', 'High', 100)], now), null);
});

test('dialogue speaks back in the chosen language', () => {
  const p = { hazards: ['crack', 'smoke'], locality: 'Bokapahari', landmark: 'school', peopleAtRisk: ['children'], missing: [], confidence: 1 };
  assert.match(dialogue.readBack(p, 'hi'), /daraar aur dhuan/);
  assert.match(dialogue.readBack(p, 'en'), /cracks and smoke/);
  assert.match(dialogue.confirmation('JB-0042', 'hi'), /J B 42/);
  assert.strictEqual(dialogue.followUp({ ...p, locality: null, missing: ['place'] }, 'hi').field, 'place');
});

test('spoken Hindi numbers work for ticket lookup', () => {
  assert.deepStrictEqual(detect('जेबी बयालीस का क्या हुआ'), { intent: 'status', ticket: 'JB-0042' });
  assert.deepStrictEqual(detect('JB satrah ka haal'), { intent: 'status', ticket: 'JB-0017' });
  assert.deepStrictEqual(detect('जेबी इक्कीस का हाल'), { intent: 'status', ticket: 'JB-0021' });
});

test('hotspot alert fires once when 3 reports arrive in 6 hours', () => {
  const { hotspotCheck } = require('../lib/geo');
  const t = Date.parse('2026-11-29T12:00:00Z');
  const mk = (h, extra = []) => ({ locality: 'Bera', status: 'New', created_at: new Date(t - h * 36e5).toISOString(), extra_transcripts: extra });
  const alerted = new Map();
  assert.strictEqual(hotspotCheck([mk(1), mk(2)], 'Bera', alerted, t), null);
  const a = hotspotCheck([mk(1), mk(2, [{ at: new Date(t - 36e5).toISOString() }])], 'Bera', alerted, t);
  assert.strictEqual(a.reports, 3);
  assert.strictEqual(hotspotCheck([mk(1), mk(2), mk(3)], 'Bera', alerted, t), null, 'no repeat alert within the window');
  assert.strictEqual(hotspotCheck([mk(1), mk(2), mk(30)], 'Bera', new Map(), t), null, 'old reports do not count');
});
