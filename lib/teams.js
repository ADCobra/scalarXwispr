const { metres } = require('./dedupe');

function nearest(teams, point) {
  const free = teams.filter(t => t.available);
  if (!free.length) return null;
  if (!point || point.lat == null || point.lng == null) return { ...free[0], distance: null };
  return free
    .map(t => ({ ...t, distance: Math.round(metres(point, t)) }))
    .sort((a, b) => a.distance - b.distance)[0];
}

const km = m => (m == null ? '' : m < 1000 ? `${m} m away` : `${(m / 1000).toFixed(1)} km away`);

module.exports = { nearest, km };
