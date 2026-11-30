const DAY = 864e5;

const sigmoid = z => 1 / (1 + Math.exp(-z));

function buildDataset({ cells, events, featuresAt, start, end, stepDays = 7, horizonWeeks = 4 }) {
  const horizon = horizonWeeks * 7 * DAY;
  const rows = [];
  for (let t = start; t + horizon <= end; t += stepDays * DAY) {
    for (const cell of cells) {
      const y = events.some(e => e.cell === cell && e.at >= t && e.at < t + horizon) ? 1 : 0;
      rows.push({ t, cell, x: featuresAt(cell, t), y });
    }
  }
  return rows;
}

function timeSplit(rows, trainShare = 0.7) {
  const times = [...new Set(rows.map(r => r.t))].sort((a, b) => a - b);
  if (times.length < 2) return { train: rows, test: [], cutoff: null };
  const cutoff = times[Math.min(times.length - 1, Math.max(1, Math.floor(times.length * trainShare)))];
  return { train: rows.filter(r => r.t < cutoff), test: rows.filter(r => r.t >= cutoff), cutoff };
}

function trainLogistic(rows, { epochs = 400, lr = 0.5, l2 = 0.001 } = {}) {
  const n = rows.length;
  const dim = n ? rows[0].x.length : 0;
  const w = new Array(dim).fill(0);
  let b = 0;
  const pos = rows.filter(r => r.y).length;
  const posWeight = pos ? (n - pos) / pos : 1;
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(dim).fill(0);
    let gb = 0, total = 0;
    for (const r of rows) {
      const k = r.y ? posWeight : 1;
      const err = (sigmoid(b + r.x.reduce((s, v, i) => s + v * w[i], 0)) - r.y) * k;
      for (let i = 0; i < dim; i++) gw[i] += err * r.x[i];
      gb += err;
      total += k;
    }
    for (let i = 0; i < dim; i++) w[i] -= lr * (gw[i] / total + l2 * w[i]);
    b -= lr * (gb / total);
  }
  return { weights: w, bias: b };
}

function predict(model, x) {
  return sigmoid(model.bias + x.reduce((s, v, i) => s + v * (model.weights[i] || 0), 0));
}

function auc(scores, labels) {
  const pos = [], neg = [];
  scores.forEach((s, i) => (labels[i] ? pos : neg).push(s));
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const q of neg) wins += p > q ? 1 : p === q ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

function precisionRecall(scores, labels, threshold = 0.5) {
  let tp = 0, fp = 0, fn = 0;
  scores.forEach((s, i) => {
    if (s >= threshold && labels[i]) tp++;
    else if (s >= threshold) fp++;
    else if (labels[i]) fn++;
  });
  return { precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, threshold };
}

module.exports = { buildDataset, timeSplit, trainLogistic, predict, auc, precisionRecall, sigmoid };
