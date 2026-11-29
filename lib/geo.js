const { localitiesRaw } = require('./lexicon');
const { metres } = require('./dedupe');

const MAX_SNAP_M = 3000;
const ALERT_WINDOW_H = 6;
const ALERT_MIN_REPORTS = 3;

function nearestLocality(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return null;
  let best = null;
  for (const l of localitiesRaw) {
    const d = metres({ lat, lng }, l);
    if (!best || d < best.distance) best = { name: l.name, lat: l.lat, lng: l.lng, distance: Math.round(d) };
  }
  return best && best.distance <= MAX_SNAP_M ? best : null;
}

function hotspotCheck(reports, locality, alerted, now = Date.now()) {
  if (!locality) return null;
  const since = now - ALERT_WINDOW_H * 36e5;
  let people = 0;
  for (const r of reports) {
    if (r.locality !== locality || r.status === 'Resolved') continue;
    const times = [r.created_at, ...r.extra_transcripts.map(e => e.at)].map(t => new Date(t).getTime());
    people += times.filter(t => t >= since).length;
  }
  if (people < ALERT_MIN_REPORTS) return null;
  const last = alerted.get(locality);
  if (last && now - last < ALERT_WINDOW_H * 36e5) return null;
  alerted.set(locality, now);
  return { locality, reports: people, hours: ALERT_WINDOW_H, at: new Date(now).toISOString() };
}

module.exports = { nearestLocality, hotspotCheck, ALERT_WINDOW_H, ALERT_MIN_REPORTS };
