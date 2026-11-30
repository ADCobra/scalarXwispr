const LABEL = { smoke: 'smoke', fire: 'fire', crack: 'cracks', subsidence: 'ground sinking', heat: 'hot ground', gas: 'gas' };
const NEAR = { children: 'children nearby', school: 'school nearby', homes: 'homes nearby', elderly: 'elderly nearby', people: 'people nearby', 'public place': 'public place nearby' };
const VULNERABLE = ['children', 'school'];
const MIN_CONFIDENCE = 0.55;

const TIER_NAME = { review: 'Unclear', high: 'High', merge: 'Repeat', medium: 'Medium', low: 'Low' };

function reasonFor(tier, f) {
  const bits = [];
  if (f.hazards.length) bits.push(f.hazards.map(h => LABEL[h] || h).join(' + '));
  else bits.push(f.voiceNote ? 'voice note, no text' : 'no hazard understood');
  for (const p of f.people) if (NEAR[p]) bits.push(NEAR[p]);
  if (f.reporters > 1) bits.push(`${f.reporters} people reported`);
  if (f.recent >= 2) bits.push(`${f.recent} reports in ${f.windowHours || 6}h`);
  if (f.hotspot) bits.push('hotspot');
  if (f.reopened) bits.push('resident says not fixed');
  if (f.worse) bits.push('resident says it is getting worse');
  if (tier === 'review' || (f.confidence != null && f.confidence < 0.8)) bits.push(`understanding ${Math.round((f.confidence || 0) * 100)}% sure`);
  return `${TIER_NAME[tier]}: ${bits.join(' + ')}`;
}

function decide(f) {
  const facts = { hazards: [], people: [], reporters: 1, recent: 0, confidence: 1, ...f };
  let tier;
  const vulnerable = facts.people.some(p => VULNERABLE.includes(p));
  const severe = facts.urgency === 'High' || facts.hotspot || vulnerable || facts.worse;
  if (!facts.hazards.length || (facts.confidence ?? 1) < MIN_CONFIDENCE) tier = 'review';
  else if (severe) tier = 'high';
  else if (facts.merged) tier = 'merge';
  else if (facts.urgency === 'Medium' || facts.reopened) tier = 'medium';
  else tier = 'low';
  return { tier, reason: reasonFor(tier, facts), needsOfficer: tier === 'high' || tier === 'review', autoApprove: tier === 'medium' };
}

module.exports = { decide, reasonFor, LABEL, MIN_CONFIDENCE };
