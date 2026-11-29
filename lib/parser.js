const lex = require('./lexicon');
const { normalize, detectScript } = require('./normalize');
const { findPhrase } = require('./fuzzy');
const classifier = require('./classifier');
const urgency = require('./urgency');

const MODEL_ACCEPT = 0.9;
const MODEL_MAYBE = 0.45;
const MODEL_VETO = 0.1;
const DISPLAY = { skool: 'school', vidyalay: 'school', khadan: 'khadaan' };

function matchGroups(tokens, groups) {
  const hits = {};
  for (const [key, phrases] of Object.entries(groups)) {
    for (const p of phrases) {
      const at = findPhrase(tokens, p);
      if (at < 0) continue;
      const exact = p.every((w, k) => tokens[at + k] === w);
      if (!hits[key] || (exact && !hits[key].exact)) hits[key] = { at, len: p.length, exact };
      if (exact) break;
    }
  }
  return hits;
}

function findLocality(tokens) {
  let best = null;
  for (const loc of lex.localities) {
    for (const key of loc.keys) {
      const at = findPhrase(tokens, key);
      if (at >= 0 && (!best || key.length > best.len)) best = { loc, at, len: key.length };
    }
  }
  return best && best.loc;
}

function findLandmark(tokens, rawTokens) {
  for (const lm of lex.landmarks) {
    const at = findPhrase(tokens, lm.tokens);
    if (at >= 0) {
      const after = rawTokens.slice(at + lm.tokens.length, at + lm.tokens.length + 2).join(' ');
      const rel = /^(ke|ki|ka)\s+(paas|pas|peeche|peechhe|piche|pichhe|samne|saamne|saamane|andar|bagal|upar|oopar|neeche|neechhe)/.exec(after);
      const name = DISPLAY[lm.word] || lm.word;
      return rel ? `${name} ${rel[0]}` : name;
    }
  }
  return null;
}

function countUrgency(tokens) {
  return lex.urgency.filter(p => findPhrase(tokens, p) >= 0).length;
}

function parse(text, opts = {}) {
  const { tokens, raw, roman } = normalize(text);
  const ruleMatches = matchGroups(tokens, lex.hazards);
  const ruleHits = Object.keys(ruleMatches);
  const probs = classifier.predict(text);

  const hazards = new Set();
  const uncertain = [];
  for (const label of Object.keys(lex.hazards)) {
    const p = probs[label] ?? 0;
    const rule = ruleHits.includes(label);
    const exact = rule && ruleMatches[label].exact;
    if (exact || (rule && p >= MODEL_MAYBE)) hazards.add(label);
    else if (rule && p >= MODEL_VETO) { hazards.add(label); uncertain.push(label); }
    else if (!rule && p >= MODEL_ACCEPT) { hazards.add(label); uncertain.push(label); }
    else if (rule || p >= MODEL_MAYBE) uncertain.push(label);
  }

  const peopleAtRisk = Object.keys(matchGroups(tokens, lex.people));
  const locality = findLocality(tokens);
  const landmark = findLandmark(tokens, raw);
  const urgencyWords = countUrgency(tokens);
  const hz = [...hazards];
  const points = urgency.score({ hazards: hz, peopleAtRisk, urgencyWords });

  const confidence = hz.length === 0 ? 0
    : hz.reduce((s, h) => s + (ruleHits.includes(h) ? 0.5 : 0) + Math.min(probs[h] || 0, 1) * 0.5, 0) / hz.length;

  const missing = [];
  if (hz.length === 0) missing.push('hazard');
  if (!locality && !opts.hasCoords) missing.push('place');

  return {
    transcript: String(text || '').trim(),
    roman,
    script: detectScript(text),
    hazards: hz,
    uncertain,
    locality: locality ? locality.name : null,
    lat: locality ? locality.lat : null,
    lng: locality ? locality.lng : null,
    landmark,
    peopleAtRisk,
    urgencyWords,
    points,
    urgency: urgency.level(points),
    confidence: Math.round(confidence * 100) / 100,
    signals: { rules: ruleHits, model: Object.fromEntries(Object.entries(probs).map(([k, v]) => [k, Math.round(v * 100) / 100])) },
    missing,
    needsClarification: missing.length > 0 || (hz.length > 0 && confidence < 0.55)
  };
}

function merge(base, extra) {
  const combined = parse(`${base.transcript} ${extra}`);
  return { ...combined, transcript: `${base.transcript} — ${String(extra).trim()}` };
}

module.exports = { parse, merge };
