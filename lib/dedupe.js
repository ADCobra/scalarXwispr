const WINDOW_HOURS = 72;
const RADIUS_M = 150;

function metres(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function findDuplicate(candidate, openReports, now = Date.now()) {
  if (!candidate.hazards || !candidate.hazards.length) return null;
  let best = null;
  for (const r of openReports) {
    if (r.status === 'Resolved') continue;
    if ((now - new Date(r.created_at).getTime()) / 36e5 > WINDOW_HOURS) continue;
    const overlap = r.hazards.some(h => candidate.hazards.includes(h));
    if (!overlap) continue;
    const sameLandmark = candidate.landmark && r.landmark && candidate.landmark.split(' ')[0] === r.landmark.split(' ')[0];
    let near = false;
    if (candidate.lat != null && r.lat != null) near = metres(candidate, r) <= RADIUS_M;
    const sameArea = candidate.locality && candidate.locality === r.locality;
    if ((sameArea && (sameLandmark || !candidate.landmark || !r.landmark)) || (near && !candidate.locality)) {
      if (!best || new Date(r.created_at) > new Date(best.created_at)) best = r;
    }
  }
  return best;
}

module.exports = { findDuplicate, metres };
