const HAZARD_POINTS = { subsidence: 5, fire: 4, crack: 3, gas: 3, smoke: 2, heat: 1 };
const PEOPLE_POINTS = { children: 3, school: 3, homes: 2, elderly: 2, people: 1, 'public place': 1 };

function score({ hazards = [], peopleAtRisk = [], urgencyWords = 0, reporters = 1 }) {
  let pts = 0;
  for (const h of hazards) pts += HAZARD_POINTS[h] || 0;
  if (hazards.length > 1) pts += 1;
  for (const p of peopleAtRisk) pts += PEOPLE_POINTS[p] || 0;
  pts += Math.min(urgencyWords, 3) * 1.5;
  pts += Math.min(reporters - 1, 4);
  return pts;
}

function level(points) {
  if (points >= 8) return 'High';
  if (points >= 4) return 'Medium';
  return 'Low';
}

const WEIGHT = { High: 3, Medium: 2, Low: 1 };

module.exports = { score, level, WEIGHT, HAZARD_POINTS };
