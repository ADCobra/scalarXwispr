const fs = require('fs');
const path = require('path');
const { normalize } = require('./normalize');

const MODEL_PATH = process.env.MODEL_PATH || path.join(__dirname, 'model.json');
let model = null;

function grams(text) {
  const out = [];
  for (const tok of normalize(text).tokens) {
    const w = `^${tok}$`;
    for (let n = 3; n <= 5; n++) {
      for (let i = 0; i + n <= w.length; i++) out.push(w.slice(i, i + n));
    }
    out.push(`w:${tok}`);
  }
  return out;
}

function load() {
  if (model) return model;
  if (!fs.existsSync(MODEL_PATH)) return null;
  model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
  return model;
}

function predict(text) {
  const m = load();
  if (!m) return {};
  const idx = [...new Set(grams(text))].map(g => m.vocab[g]).filter(i => i !== undefined);
  const result = {};
  for (const [label, c] of Object.entries(m.classes)) {
    let z = c.bias;
    for (const i of idx) z += c.w[i];
    result[label] = 1 / (1 + Math.exp(-z));
  }
  return result;
}

function reload() {
  model = null;
  return load();
}

module.exports = { grams, predict, load, reload, MODEL_PATH };
