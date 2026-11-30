const fs = require('fs');
const path = require('path');
const grid = require('./grid');
const { metres } = require('./dedupe');

const DEFAULT_DIR = path.join(__dirname, '..', 'data', 'layers');
const NAMES = ['lst', 'insar', 'firms', 'fire_zones'];
const LABEL = {
  lst: 'NASA/USGS Landsat surface temperature',
  insar: 'Sentinel-1 ground movement (InSAR, via NASA ASF)',
  firms: 'NASA FIRMS active fire',
  fire_zones: 'Known fire zones'
};
const NOT_GENERATED = 'Satellite layer not generated yet';
const REQUIRED = ['source', 'product', 'scenes', 'processing', 'generated_at'];
const SUBSIDENCE_FLOOR_MM_YR = -10;
const MIN_CELLS_FOR_NOISE = 30;

function median(list) {
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function insarNoise(d) {
  const v = Object.values(d.cells).map(c => c.velocity_mm_yr).filter(Number.isFinite);
  if (v.length < MIN_CELLS_FOR_NOISE) return { noise_mm_yr: null, threshold_mm_yr: SUBSIDENCE_FLOOR_MM_YR };
  const m = median(v);
  const sigma = 1.4826 * median(v.map(x => Math.abs(x - m)));
  return { noise_mm_yr: Math.round(sigma * 10) / 10, threshold_mm_yr: Math.round(Math.min(SUBSIDENCE_FLOOR_MM_YR, -2 * sigma) * 10) / 10 };
}

function validate(name, d) {
  if (!d || typeof d !== 'object') return 'not a JSON object';
  if (d.layer !== name) return `expected layer "${name}"`;
  const p = d.provenance;
  if (!p) return 'missing provenance';
  const missing = REQUIRED.filter(k => p[k] === undefined || p[k] === null || p[k] === '');
  if (missing.length) return `provenance missing ${missing.join(', ')}`;
  if (!Array.isArray(p.scenes) || !p.scenes.length) return 'provenance lists no scenes or granules';
  if ((name === 'lst' || name === 'insar') && (!d.cells || typeof d.cells !== 'object')) return 'missing cells';
  if (name === 'firms' && !Array.isArray(d.points)) return 'missing points';
  if (name === 'fire_zones' && !Array.isArray(d.features)) return 'missing features';
  return null;
}

function summary(name, d) {
  if (name === 'lst') return { cells: Object.keys(d.cells).length, anomalies: Object.values(d.cells).filter(c => c.thermal_anomaly).length, threshold_c: d.threshold_c, area_median_c: d.area_median_c };
  if (name === 'insar') {
    const n = insarNoise(d);
    const flagged = Object.values(d.cells).filter(c => c.velocity_mm_yr <= n.threshold_mm_yr).length;
    return { cells: Object.keys(d.cells).length, period: d.period, min_coherence: d.min_coherence, reference: d.reference, ...n, flagged };
  }
  if (name === 'firms') return { points: d.points.length, period: d.period };
  return { zones: d.features.length };
}

function load(dir = process.env.LAYERS_DIR || DEFAULT_DIR) {
  const g = grid.load(fs.existsSync(path.join(dir, 'grid.json')) ? dir : DEFAULT_DIR);
  const layers = {};
  for (const name of NAMES) {
    const file = path.join(dir, `${name}.json`);
    const entry = { name, label: LABEL[name], available: false, reason: NOT_GENERATED, data: null };
    if (fs.existsSync(file)) {
      try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        const empty = name === 'fire_zones' && !d.provenance && Array.isArray(d.features) && !d.features.length;
        const err = empty ? null : validate(name, d);
        if (empty) entry.reason = NOT_GENERATED;
        else if (err) entry.reason = `Layer file is invalid: ${err}`;
        else Object.assign(entry, { available: true, reason: null, data: d, provenance: d.provenance, summary: summary(name, d) });
      } catch (e) {
        entry.reason = `Layer file could not be read: ${e.message}`;
      }
    }
    layers[name] = entry;
  }
  return { dir, grid: g, layers };
}

const available = (L, name) => Boolean(L.layers[name] && L.layers[name].available);
const subsidenceThreshold = L => (available(L, 'insar') ? L.layers.insar.summary.threshold_mm_yr : SUBSIDENCE_FLOOR_MM_YR);

function cellAt(L, name, lat, lng) {
  if (!available(L, name)) return null;
  const id = grid.cellOf(L.grid, lat, lng);
  return id && L.layers[name].data.cells[id] ? { id, ...L.layers[name].data.cells[id] } : null;
}

function cellsNear(L, name, lat, lng, radiusM) {
  if (!available(L, name)) return null;
  const cells = L.layers[name].data.cells;
  return grid.within(L.grid, lat, lng, radiusM).filter(c => cells[c.id]).map(c => ({ ...c, ...cells[c.id] }));
}

function firmsNear(L, lat, lng, radiusM) {
  if (!available(L, 'firms')) return null;
  return L.layers.firms.data.points
    .map(p => ({ ...p, distance: Math.round(metres({ lat, lng }, p)) }))
    .filter(p => p.distance <= radiusM)
    .sort((a, b) => a.distance - b.distance);
}

function nearestFirms(L, lat, lng) {
  if (!available(L, 'firms')) return null;
  let best = null;
  for (const p of L.layers.firms.data.points) {
    const d = metres({ lat, lng }, p);
    if (!best || d < best.distance) best = { ...p, distance: Math.round(d) };
  }
  return best || { distance: Infinity };
}

function rings(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function insideRing(ring, lat, lng) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentDistance(lat, lng, a, b) {
  const k = 111320, kx = k * Math.cos((lat * Math.PI) / 180);
  const px = lng * kx, py = lat * k;
  const ax = a[0] * kx, ay = a[1] * k, bx = b[0] * kx, by = b[1] * k;
  const dx = bx - ax, dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function fireZone(L, lat, lng) {
  if (!available(L, 'fire_zones')) return null;
  let best = { inside: false, distance: Infinity, name: null };
  for (const f of L.layers.fire_zones.data.features) {
    const name = (f.properties && f.properties.name) || 'fire zone';
    for (const poly of rings(f.geometry || {})) {
      if (insideRing(poly[0], lat, lng) && !poly.slice(1).some(h => insideRing(h, lat, lng))) return { inside: true, distance: 0, name };
      for (const ring of poly) {
        for (let i = 1; i < ring.length; i++) {
          const d = segmentDistance(lat, lng, ring[i - 1], ring[i]);
          if (d < best.distance) best = { inside: false, distance: Math.round(d), name };
        }
      }
    }
  }
  return best;
}

function publicMeta(L) {
  return Object.fromEntries(NAMES.map(n => {
    const e = L.layers[n];
    return [n, { name: n, label: e.label, available: e.available, reason: e.reason, provenance: e.provenance || null, summary: e.summary || null }];
  }));
}

module.exports = { load, validate, available, subsidenceThreshold, insarNoise, SUBSIDENCE_FLOOR_MM_YR, cellAt, cellsNear, firmsNear, nearestFirms, fireZone, publicMeta, NAMES, LABEL, NOT_GENERATED };
