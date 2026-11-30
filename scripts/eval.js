const fs = require('fs');
const path = require('path');
const { parse } = require('../lib/parser');
const classifier = require('../lib/classifier');

const LABELS = ['smoke', 'fire', 'crack', 'subsidence', 'heat', 'gas'];

function loadRows() {
  return fs.readFileSync(path.join(__dirname, '..', 'data', 'eval-sentences.csv'), 'utf8')
    .trim().split('\n').slice(1).map(l => {
      const [text, labels = ''] = l.split('|');
      return { text, labels: labels.split(',').map(s => s.trim()).filter(Boolean) };
    });
}

function score(rows, name, predictFn, quiet) {
  const per = Object.fromEntries(LABELS.map(l => [l, { tp: 0, fp: 0, fn: 0 }]));
  let exact = 0;
  for (const r of rows) {
    const got = predictFn(r.text);
    if (got.length === r.labels.length && got.every(g => r.labels.includes(g))) exact++;
    for (const l of LABELS) {
      const yes = got.includes(l), truth = r.labels.includes(l);
      if (yes && truth) per[l].tp++; else if (yes) per[l].fp++; else if (truth) per[l].fn++;
    }
  }
  const sum = Object.values(per).reduce((a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn }), { tp: 0, fp: 0, fn: 0 });
  const f = c => {
    const p = c.tp / (c.tp + c.fp || 1), r = c.tp / (c.tp + c.fn || 1);
    return { precision: +p.toFixed(2), recall: +r.toFixed(2), f1: +(2 * p * r / (p + r || 1)).toFixed(2) };
  };
  if (!quiet) {
    console.log(`\n${name}: ${exact}/${rows.length} sentences fully correct (${Math.round(exact / rows.length * 100)}%)`);
    console.table(Object.fromEntries([...LABELS.map(l => [l, f(per[l])]), ['overall', f(sum)]]));
  }
  return { exact, total: rows.length, ...f(sum) };
}

function evaluate({ quiet = false } = {}) {
  const rows = loadRows();
  if (!quiet) console.log(`Evaluating on ${rows.length} sentences in data/eval-sentences.csv (never used for training)`);
  return {
    rulesOnly: score(rows, 'Keyword rules only', t => parse(t).signals.rules, quiet),
    modelOnly: score(rows, 'Trained model only (p > 0.5)', t => Object.entries(classifier.predict(t)).filter(([, p]) => p > 0.5).map(([l]) => l), quiet),
    combined: score(rows, 'Jharia Bol parser (rules + model vote)', t => parse(t).hazards, quiet)
  };
}

if (require.main === module) {
  const results = evaluate();
  if (process.argv.includes('--json')) {
    fs.writeFileSync(path.join(__dirname, '..', 'data', 'eval-results.json'), JSON.stringify({ ...results, at: new Date().toISOString() }, null, 2));
  }
}

module.exports = { evaluate };
