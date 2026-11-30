const fs = require('fs');
const path = require('path');
const grid = require('../lib/grid');
const layers = require('../lib/layers');
const risk = require('../lib/risk');
const rm = require('../lib/riskmodel');

const DAY = 864e5;

function train({ L, reports, events, now = Date.now(), horizonWeeks = 4, stepDays = 7, trainShare = 0.7 }) {
  const labelled = events.map(e => ({ ...e, cell: e.cell || grid.cellOf(L.grid, e.lat, e.lng), at: e.at ?? Date.parse(e.occurred_at) })).filter(e => e.cell && Number.isFinite(e.at));
  const cells = [...new Set([...reports.map(r => grid.cellOf(L.grid, r.lat, r.lng)), ...labelled.map(e => e.cell)].filter(Boolean))];
  const times = [...reports.map(r => Date.parse(r.created_at)), ...labelled.map(e => e.at)].filter(Number.isFinite);
  if (!times.length) return { ok: false, why: 'no reports or events to learn from', events: labelled.length };
  const start = Math.min(...times) - stepDays * DAY;
  const rows = rm.buildDataset({ cells, events: labelled, start, end: now, stepDays, horizonWeeks, featuresAt: (cell, t) => risk.featuresAt(L, reports, cell, t) });
  const { train: tr, test, cutoff } = rm.timeSplit(rows, trainShare);
  const pos = list => list.filter(r => r.y).length;
  const base = { events: labelled.length, rows: rows.length, cells: cells.length, train: tr.length, test: test.length, trainPositives: pos(tr), testPositives: pos(test) };
  if (!pos(tr) || !pos(test) || pos(tr) === tr.length) return { ok: false, why: 'need events both before and after the time split to train and evaluate', ...base };
  const model = rm.trainLogistic(tr);
  const scores = test.map(r => rm.predict(model, r.x));
  const labels = test.map(r => r.y);
  return {
    ok: true,
    model: {
      kind: 'risk-logistic', features: risk.FEATURES, weights: model.weights.map(w => Math.round(w * 1e4) / 1e4), bias: Math.round(model.bias * 1e4) / 1e4,
      ...base, horizon_weeks: horizonWeeks, step_days: stepDays, cutoff: new Date(cutoff).toISOString(),
      auc: rm.auc(scores, labels), ...rm.precisionRecall(scores, labels, 0.5),
      layers: Object.fromEntries(layers.NAMES.map(n => [n, L.layers[n].available ? { source: L.layers[n].provenance.source, generated_at: L.layers[n].provenance.generated_at } : null])),
      trained_at: new Date(now).toISOString()
    }
  };
}

function main() {
  const db = require('../lib/db');
  const L = layers.load();
  const out = train({ L, reports: db.list(), events: db.groundEvents(), horizonWeeks: Number(process.env.RISK_HORIZON_WEEKS) || 4 });
  const need = risk.minLabels();
  if (!out.ok) {
    console.log(`not trained: ${out.why}`);
    console.log(`confirmed ground events: ${out.events} (the app uses a trained model only at ${need}+)`);
    process.exit(0);
  }
  const m = out.model;
  fs.mkdirSync(path.dirname(risk.RISK_MODEL_PATH), { recursive: true });
  fs.writeFileSync(risk.RISK_MODEL_PATH, JSON.stringify(m, null, 1));
  const f = v => (v === null ? 'n/a' : v.toFixed(2));
  console.log(`rows ${m.rows} (${m.cells} cells) · train ${m.train} before ${m.cutoff.slice(0, 10)} · test ${m.test} after`);
  console.log(`events ${m.events} · AUC ${f(m.auc)} · precision ${f(m.precision)} · recall ${f(m.recall)} on later data`);
  console.log(`wrote ${risk.RISK_MODEL_PATH}${m.events < need ? ` — the app keeps the risk index until ${need} events are confirmed` : ' — the app now uses this model'}`);
}

if (require.main === module) main();

module.exports = { train };
