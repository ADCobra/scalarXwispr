const lex = require('./lexicon');

const WISPR_URL = process.env.WISPR_API_URL || 'https://platform-api.wisprflow.ai/api/v1/dash/api';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const keys = () => ({
  wispr: Boolean(process.env.WISPR_API_KEY),
  gemini: Boolean(process.env.GEMINI_API_KEY)
});

const dictionaryContext = [...lex.localitiesRaw.map(l => l.name), 'daraar', 'dhuan', 'dhansna', 'gadda', 'badbu', 'khadaan', 'colliery', 'BCCL', 'JRDA', 'Jharia Bol'];

async function withTimeout(promise, ms) {
  let t;
  const timer = new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); });
  try { return await Promise.race([promise, timer]); } finally { clearTimeout(t); }
}

async function wisprTranscribe(audioBase64, lang = 'hi') {
  if (!process.env.WISPR_API_KEY) {
    const err = new Error('WISPR_API_KEY not set');
    err.code = 'NO_KEY';
    throw err;
  }
  const language = lang === 'other' ? undefined : [lang];
  const bodies = [
    { audio: audioBase64, language, context: { app: { type: 'other' }, dictionary_context: dictionaryContext } },
    { audio: audioBase64, language: language && language[0], properties: { dictionary_context: dictionaryContext } }
  ];
  let lastErr;
  for (const body of bodies) {
    const res = await withTimeout(fetch(WISPR_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WISPR_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }), 20000);
    if (res.ok) {
      const data = await res.json();
      return { text: data.text || '', language: data.detected_language || lang, ms: data.total_time, provider: 'wispr' };
    }
    lastErr = new Error(`Wispr API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    if (res.status === 401 || res.status === 413) break;
  }
  throw lastErr;
}

async function geminiRefine(text) {
  if (!process.env.GEMINI_API_KEY) return null;
  const prompt = `A resident of the Jharia coalfield reported a hazard by voice (Hindi, Bengali, English or a mix). Transcript: """${text}"""
Return only JSON: {"hazards": [subset of "smoke","fire","crack","subsidence","heat","gas"], "peopleAtRisk": [subset of "children","school","homes","people","elderly","public place"], "place": string or null}`;
  try {
    const res = await withTimeout(fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } })
    }), 6000);
    if (!res.ok) return null;
    const data = await res.json();
    const out = JSON.parse(data.candidates[0].content.parts[0].text);
    const okH = ['smoke', 'fire', 'crack', 'subsidence', 'heat', 'gas'];
    return {
      hazards: (out.hazards || []).filter(h => okH.includes(h)),
      peopleAtRisk: out.peopleAtRisk || [],
      place: out.place || null
    };
  } catch {
    return null;
  }
}

async function geminiPlan({ report, reason, steps }) {
  if (!process.env.GEMINI_API_KEY) return null;
  const prompt = `You help a district officer in the Jharia coalfield. A hazard report needs action.
Ticket ${report.id} in ${report.locality || 'unknown area'}${report.landmark ? ` (${report.landmark})` : ''}. Hazards: ${report.hazards.join(', ') || 'unclear'}. People at risk: ${report.people_at_risk.join(', ') || 'none mentioned'}. Reports: ${report.reporters}.
Agent assessment: ${reason}. Proposed steps: ${steps.join('; ')}.
Write the action plan for the officer in at most 40 words, plain English, no markdown. Keep the same steps; do not invent teams or places.`;
  try {
    const res = await withTimeout(fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 120 } })
    }), 8000);
    if (!res.ok) return null;
    const data = await res.json();
    const text = String(data.candidates[0].content.parts[0].text || '').trim();
    return text ? text.slice(0, 400) : null;
  } catch {
    return null;
  }
}

module.exports = { keys, wisprTranscribe, geminiRefine, geminiPlan };
