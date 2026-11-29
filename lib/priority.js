const { WEIGHT } = require('./urgency');

const HALF_LIFE_HOURS = 36;
const LABEL = { smoke: 'smoke', fire: 'fire', crack: 'cracks', subsidence: 'ground sinking', heat: 'hot ground', gas: 'gas' };

function rank(reports, now = Date.now(), limit = 5) {
  const areas = new Map();
  for (const r of reports) {
    if (r.status === 'Resolved' || !r.locality) continue;
    const age = Math.max(0, (now - new Date(r.created_at).getTime()) / 36e5);
    const decay = Math.pow(0.5, age / HALF_LIFE_HOURS);
    const a = areas.get(r.locality) || { locality: r.locality, lat: r.lat, lng: r.lng, score: 0, reports: 0, people: 0, hazards: {}, high: 0, newest: 0, risk: new Set() };
    a.score += (WEIGHT[r.urgency] || 1) * decay * (1 + 0.25 * Math.min((r.reporters || 1) - 1, 4));
    a.reports += 1;
    a.people += r.reporters || 1;
    if (r.urgency === 'High') a.high += 1;
    for (const h of r.hazards) a.hazards[h] = (a.hazards[h] || 0) + 1;
    for (const p of r.people_at_risk) a.risk.add(p);
    a.newest = Math.max(a.newest, new Date(r.created_at).getTime());
    areas.set(r.locality, a);
  }
  return [...areas.values()]
    .map(a => {
      a.score += Math.max(0, a.reports - 2) * 0.75;
      const top = Object.entries(a.hazards).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([h]) => LABEL[h] || h);
      const hours = Math.round((now - a.newest) / 36e5);
      const bits = [`${a.people} report${a.people > 1 ? 's' : ''}`, top.join(' + ')];
      if (a.risk.size) bits.push(`near ${[...a.risk].slice(0, 2).join(', ')}`);
      bits.push(hours < 1 ? 'latest just now' : `latest ${hours}h ago`);
      return { locality: a.locality, lat: a.lat, lng: a.lng, score: Math.round(a.score * 100) / 100, reports: a.reports, high: a.high, hotspot: a.people >= 3, reason: bits.join(' · ') };
    })
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

module.exports = { rank };
