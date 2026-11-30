const fs = require('fs');
const path = require('path');
const { metres } = require('./dedupe');

function load(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'grid.json'), 'utf8'));
}

function parse(id) {
  const m = /^r(\d+)c(\d+)$/.exec(id || '');
  return m ? { row: Number(m[1]), col: Number(m[2]) } : null;
}

function cellOf(grid, lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return null;
  const b = grid.bbox;
  if (lat < b.south || lat >= b.north || lng < b.west || lng >= b.east) return null;
  const row = Math.floor((lat - b.south) / grid.dlat);
  const col = Math.floor((lng - b.west) / grid.dlng);
  if (row >= grid.rows || col >= grid.cols) return null;
  return `r${row}c${col}`;
}

function bounds(grid, id) {
  const { row, col } = parse(id);
  const s = grid.bbox.south + row * grid.dlat;
  const w = grid.bbox.west + col * grid.dlng;
  return [[s, w], [s + grid.dlat, w + grid.dlng]];
}

function center(grid, id) {
  const [[s, w], [n, e]] = bounds(grid, id);
  return { lat: (s + n) / 2, lng: (w + e) / 2 };
}

function within(grid, lat, lng, radiusM) {
  const b = grid.bbox;
  const row = Math.floor((lat - b.south) / grid.dlat);
  const col = Math.floor((lng - b.west) / grid.dlng);
  const span = Math.ceil(radiusM / grid.cell_m) + 1;
  const home = cellOf(grid, lat, lng);
  const out = [];
  for (let r = Math.max(0, row - span); r <= Math.min(grid.rows - 1, row + span); r++) {
    for (let c = Math.max(0, col - span); c <= Math.min(grid.cols - 1, col + span); c++) {
      const id = `r${r}c${c}`;
      const d = metres({ lat, lng }, center(grid, id));
      if (id === home) out.push({ id, distance: 0 });
      else if (d <= radiusM) out.push({ id, distance: Math.round(d) });
    }
  }
  return out.sort((a, b2) => a.distance - b2.distance);
}

function* cells(grid) {
  for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) yield `r${r}c${c}`;
}

module.exports = { load, parse, cellOf, bounds, center, within, cells };
