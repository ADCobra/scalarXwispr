const fs = require('fs');
const path = require('path');
const grid = require('./grid');
const layers = require('./layers');
const riskmodel = require('./riskmodel');
const { WEIGHT } = require('./urgency');

const WEIGHTS = { reports: 0.35, subsidence: 0.25, heat: 0.2, firms: 0.1, fireZone: 0.1 };
const FEATURES = Object.keys(WEIGHTS);
const NAME = { reports: 'reports', subsidence: 'subsidence', heat: 'heat', firms: 'active fire', fireZone: 'fire zone' };
const LAYER_OF = { subsidence: 'insar', heat: 'lst', firms: 'firms', fireZone: 'fire_zones' };
const INDEX_LABEL = 'Risk index — not a trained prediction';
const ADVICE = 'Higher risk of ground events; inspect first';
const HALF_LIFE_DAYS = 14;
const SATURATE = { reports: 3, heatC: 8, distanceM: 1000 };
const RISK_MODEL_PATH = process.env.RISK_MODEL_PATH || path.join(__dirname, '..', 'storage', 'risk-model.json');
const minLabels = () => Number(process.env.MIN_RISK_LABELS) || 50;

const clamp = v => Math.max(0, Math.min(1, v));
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

function reportSignals(g, reports, now) {
  const raw = new Map();
  for (const r of reports) {
    const at = Date.parse(r.created_at);
    if (at > now) continue;
    const id = grid.cellOf(g, r.lat, r.lng);
    if (!id) continue;
    const decay = Math.pow(0.5, (now - at) / 864e5 / HALF_LIFE_DAYS);
    const repeat = 1 + 0.25 * Math.min((r.reporters || 1) - 1, 4);
    const cell = raw.get(id) || { sum: 0, count: 0 };
    cell.sum += (WEIGHT[r.urgency] || 1) * decay * repeat;
    cell.count += 1;
    raw.set(id, cell);
  }
  return raw;
}

function components(L, id, reportCell) {
  const c = grid.center(L.grid, id);
  const out = { reports: clamp(1 - Math.exp(-((reportCell && reportCell.sum) || 0) / SATURATE.reports)) };
  if (layers.available(L, 'insar')) {
    const cell = L.layers.insar.data.cells[id];
    const limit = layers.subsidenceThreshold(L);
    out.subsidence = cell ? (cell.velocity_mm_yr > limit ? 0 : clamp(cell.velocity_mm_yr / (2 * limit))) : null;
  }
  if (layers.available(L, 'lst')) {
    const cell = L.layers.lst.data.cells[id];
    out.heat = cell ? clamp(cell.anomaly_c / SATURATE.heatC) : null;
  }
  if (layers.available(L, 'firms')) {
    const f = layers.nearestFirms(L, c.lat, c.lng);
    out.firms = clamp(1 - f.distance / SATURATE.distanceM);
  }
  if (layers.available(L, 'fire_zones')) {
    const z = layers.fireZone(L, c.lat, c.lng);
    out.fireZone = z.inside ? 1 : clamp(1 - z.distance / SATURATE.distanceM);
  }
  return out;
}

function featureVector(comp) {
  return FEATURES.map(k => (comp[k] === null || comp[k] === undefined ? 0 : comp[k]));
}

function indexScore(comp) {
  const used = FEATURES.filter(k => comp[k] !== null && comp[k] !== undefined);
  const total = used.reduce((s, k) => s + WEIGHTS[k], 0);
  const weights = Object.fromEntries(used.map(k => [k, round(WEIGHTS[k] / total)]));
  const parts = used.map(k => ({ k, v: (WEIGHTS[k] / total) * comp[k] }));
  const score = parts.reduce((s, p) => s + p.v, 0);
  return { score: round(score), weights, breakdown: breakdown(parts, score) };
}

function breakdown(parts, score) {
  if (!score) return { shares: {}, text: 'no signal' };
  const live = parts.filter(p => p.v > 0).sort((a, b) => b.v - a.v);
  const pct = live.map(p => Math.round((p.v / score) * 100));
  pct[0] += 100 - pct.reduce((s, v) => s + v, 0);
  const kept = live.map((p, i) => [p.k, pct[i]]).filter(([, v]) => v > 0);
  return { shares: Object.fromEntries(kept), text: kept.map(([k, v]) => `${v}% ${NAME[k]}`).join(', ') };
}

function loadModel(file = RISK_MODEL_PATH) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function mode(model, eventsCount) {
  const need = minLabels();
  if (model && model.events >= need && Array.isArray(model.weights)) {
    const auc = typeof model.auc === 'number' ? model.auc.toFixed(2) : 'n/a';
    return { kind: 'trained', label: `Trained risk model (${model.events} events, AUC ${auc} on later data)`, events: model.events, need };
  }
  const have = Math.max(eventsCount, model ? model.events || 0 : 0);
  return { kind: 'index', label: INDEX_LABEL, events: have, need, missing: Math.max(0, need - have), note: `A trained model needs ${need} confirmed ground events; ${have} so far, ${Math.max(0, need - have)} still needed.` };
}

function compute(L, reports, { now = Date.now(), events = [], model = loadModel(), limit = 5 } = {}) {
  const m = mode(model, events.length);
  const sig = reportSignals(L.grid, reports, now);
  const cells = [];
  for (const id of grid.cells(L.grid)) {
    const comp = components(L, id, sig.get(id));
    const idx = indexScore(comp);
    if (!idx.score) continue;
    const score = m.kind === 'trained' ? round(riskmodel.predict(model, featureVector(comp))) : idx.score;
    const satellite = FEATURES.some(k => k !== 'reports' && comp[k] > 0);
    cells.push({ id, ...grid.center(L.grid, id), bounds: grid.bounds(L.grid, id), score, index: idx.score, components: comp, weights: idx.weights, breakdown: idx.breakdown.text, shares: idx.breakdown.shares, reports: (sig.get(id) || {}).count || 0, satellite });
  }
  cells.sort((a, b) => b.score - a.score);
  const used = ['reports', ...FEATURES.filter(k => k !== 'reports' && layers.available(L, LAYER_OF[k]))];
  const dropped = FEATURES.filter(k => !used.includes(k)).map(k => ({ component: k, layer: LAYER_OF[k], reason: L.layers[LAYER_OF[k]].reason }));
  return {
    label: m.label, mode: m, advice: ADVICE, weights: WEIGHTS, used, dropped,
    generated_at: new Date(now).toISOString(),
    top: cells.slice(0, limit).map(c => ({ ...c, text: `${c.id}: ${ADVICE.toLowerCase()} (${c.breakdown})` })),
    cells
  };
}

function featuresAt(L, reports, id, t) {
  const sig = reportSignals(L.grid, reports, t);
  return featureVector(components(L, id, sig.get(id)));
}

module.exports = { compute, components, indexScore, featureVector, featuresAt, reportSignals, loadModel, mode, WEIGHTS, FEATURES, INDEX_LABEL, ADVICE, RISK_MODEL_PATH, minLabels };
