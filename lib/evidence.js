const layers = require('./layers');

const RADIUS_M = 300;
const WEIGHTS = { thermal: 2, subsidence: 3, firms: 2, fireZone: 1 };
const MAX_BOOST = 4;
const RELEVANT = {
  thermal: ['heat', 'fire', 'smoke', 'gas'],
  subsidence: ['subsidence', 'crack'],
  firms: ['fire', 'smoke', 'heat'],
  fireZone: ['fire', 'smoke', 'heat', 'gas', 'subsidence', 'crack']
};
const LAYER_OF = { thermal: 'lst', subsidence: 'insar', firms: 'firms', fireZone: 'fire_zones' };

const sceneText = p => {
  const s = (p.scenes || []).filter(x => x.date).map(x => x.date).sort();
  return s.length ? (s[0] === s[s.length - 1] ? s[0] : `${s[0]} to ${s[s.length - 1]}`) : 'undated';
};
const signed = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
const relevant = (kind, hazards) => (hazards || []).some(h => RELEVANT[kind].includes(h));
const fixture = p => /fixture/i.test(p.source || '');

function gather(L, report) {
  const { lat, lng } = report;
  const items = [];
  const missing = [];
  if (typeof lat !== 'number' || typeof lng !== 'number') return { items, missing: layers.NAMES.slice(), located: false };
  for (const name of layers.NAMES) if (!layers.available(L, name)) missing.push(name);

  const hot = layers.cellsNear(L, 'lst', lat, lng, RADIUS_M);
  if (hot) {
    const best = hot.filter(c => c.thermal_anomaly).sort((a, b) => b.anomaly_c - a.anomaly_c)[0];
    if (best) {
      const p = L.layers.lst.provenance;
      items.push({ kind: 'thermal', layer: 'lst', cell: best.id, distance: best.distance, value: best.anomaly_c,
        text: `Landsat: ${signed(best.anomaly_c)} °C above area median ${best.distance ? `${best.distance} m away` : 'in this cell'} (${best.n_scenes} scene${best.n_scenes > 1 ? 's' : ''}, ${sceneText(p)})` });
    }
  }

  const sink = layers.cellsNear(L, 'insar', lat, lng, RADIUS_M);
  if (sink) {
    const limit = layers.subsidenceThreshold(L);
    const best = sink.filter(c => c.velocity_mm_yr <= limit).sort((a, b) => a.velocity_mm_yr - b.velocity_mm_yr)[0];
    if (best) {
      const d = L.layers.insar.data;
      const noise = L.layers.insar.summary.noise_mm_yr;
      items.push({ kind: 'subsidence', layer: 'insar', cell: best.id, distance: best.distance, value: best.velocity_mm_yr,
        text: `Sentinel-1: ${signed(best.velocity_mm_yr)} mm/yr ground movement ${best.distance ? `${best.distance} m away` : 'in this cell'} (line of sight, ${best.n_pairs} pairs, ${d.period.start} to ${d.period.end}, coherence ${best.mean_coherence}${noise ? `, beyond the ±${noise} mm/yr noise level` : ''})` });
    }
  }

  const fires = layers.firmsNear(L, lat, lng, RADIUS_M);
  if (fires && fires.length) {
    const f = fires[0];
    items.push({ kind: 'firms', layer: 'firms', distance: f.distance, value: fires.length,
      text: `NASA FIRMS: ${fires.length} active-fire detection${fires.length > 1 ? 's' : ''} within ${RADIUS_M} m, nearest ${f.distance} m (${f.date}${f.frp_mw ? `, ${f.frp_mw} MW` : ''})` });
  }

  const zone = layers.fireZone(L, lat, lng);
  if (zone && zone.distance <= RADIUS_M) {
    items.push({ kind: 'fireZone', layer: 'fire_zones', distance: zone.distance, value: zone.name,
      text: zone.inside ? `Inside known fire zone "${zone.name}"` : `${zone.distance} m from known fire zone "${zone.name}"` });
  }

  for (const it of items) {
    it.relevant = relevant(it.kind, report.hazards);
    it.weight = WEIGHTS[it.kind];
    it.provenance = L.layers[it.layer].provenance;
    it.fixture = fixture(it.provenance);
  }
  return { items, missing, located: true };
}

function boost(ev) {
  const points = ev.items.filter(i => i.relevant).reduce((s, i) => s + i.weight, 0);
  return Math.min(MAX_BOOST, points);
}

function agree(ev) {
  return ev.items.some(i => i.relevant);
}

const SPOKEN = {
  thermal: { en: 'hot ground nearby', hi: 'पास में गरम ज़मीन', bn: 'কাছে গরম মাটি' },
  subsidence: { en: 'ground sinking nearby', hi: 'पास में धँसती ज़मीन', bn: 'কাছে মাটি বসে যাচ্ছে' },
  firms: { en: 'fire spotted nearby', hi: 'पास में आग', bn: 'কাছে আগুন' },
  fireZone: { en: 'a known fire zone close by', hi: 'पास में जानी हुई आग वाली ज़मीन', bn: 'কাছে পরিচিত আগুনের এলাকা' }
};
const NONE = { en: 'No satellite sign here in the layers we have so far.', hi: 'अब तक की सैटेलाइट जानकारी में यहाँ कोई संकेत नहीं है।', bn: 'এখন পর্যন্ত স্যাটেলাইট তথ্যে এখানে কোনো চিহ্ন নেই।' };
const NOT_YET = { en: 'Satellite layer not generated yet.', hi: 'सैटेलाइट जानकारी अभी तैयार नहीं है।', bn: 'স্যাটেলাইট তথ্য এখনও তৈরি হয়নি।' };
const LEAD = { en: 'Satellite shows ', hi: 'सैटेलाइट में दिखा: ', bn: 'স্যাটেলাইটে দেখা গেছে: ' };
const STOP = { en: '.', hi: '।', bn: '।' };
const AGREE = { en: ' It matches what you reported.', hi: ' यह आपकी बात से मेल खाता है।', bn: ' এটা আপনার কথার সাথে মেলে।' };

function spoken(ev, lang = 'en') {
  const l = SPOKEN.thermal[lang] ? lang : 'en';
  const all = layers.NAMES.length;
  if (ev.missing.length === all) return NOT_YET[l];
  if (!ev.items.length) return NONE[l];
  const kinds = [...new Set(ev.items.map(i => i.kind))];
  const body = kinds.map(k => SPOKEN[k][l]).join(', ');
  return `${LEAD[l]}${body}${STOP[l]}${agree(ev) ? AGREE[l] : ''}`;
}

function forResident(ev) {
  return {
    available: ev.missing.length < layers.NAMES.length,
    message: ev.missing.length === layers.NAMES.length ? layers.NOT_GENERATED : null,
    agree: agree(ev),
    hi: spoken(ev, 'hi'), en: spoken(ev, 'en'), bn: spoken(ev, 'bn')
  };
}

function forOfficer(L, ev) {
  return {
    radius_m: RADIUS_M,
    weights: WEIGHTS,
    max_boost: MAX_BOOST,
    boost: boost(ev),
    agree: agree(ev),
    items: ev.items,
    missing: ev.missing.map(n => ({ name: n, label: layers.LABEL[n], reason: L.layers[n].reason })),
    spoken: forResident(ev)
  };
}

function reasonText(ev) {
  if (!agree(ev)) return null;
  const kinds = [...new Set(ev.items.filter(i => i.relevant).map(i => ({ thermal: 'heat', subsidence: 'subsidence', firms: 'active fire', fireZone: 'fire zone' })[i.kind]))];
  return `Residents and satellite agree (${kinds.join(' + ')} within ${RADIUS_M} m)`;
}

module.exports = { gather, boost, agree, spoken, forResident, forOfficer, reasonText, RADIUS_M, WEIGHTS, MAX_BOOST, RELEVANT, LAYER_OF };
