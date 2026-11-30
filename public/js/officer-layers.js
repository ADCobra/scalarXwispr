window.JBLayers = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NOT_YET = 'Satellite layer not generated yet';
  const ramp = (stops, t) => {
    const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x));
    const f = x - i;
    const a = stops[i], b = stops[i + 1];
    return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`;
  };
  const HEAT = [[255, 253, 235], [255, 229, 102], [242, 169, 0], [17, 17, 17]];
  const SINK = [[200, 200, 200], [255, 255, 255], [255, 214, 10], [17, 17, 17]];
  const RISK = [[255, 249, 219], [255, 214, 10], [242, 169, 0], [17, 17, 17]];
  const gradient = stops => `linear-gradient(90deg, ${stops.map(s => `rgb(${s.join(',')})`).join(',')})`;

  const LEGEND = {
    lst: { title: '🌡️ NASA/USGS Landsat surface heat', bar: HEAT, ends: ['area median', '+8 °C or more'] },
    insar: { title: '🕳️ Sentinel-1 ground movement (NASA ASF)', bar: SINK, ends: ['rising', 'sinking fast'] },
    firms: { title: '🔥 NASA FIRMS fire detections', dot: '#111111' },
    fire_zones: { title: '⬛ Known fire zones', dot: '#111111' },
    risk: { title: '🛰️ Risk index', bar: RISK, ends: ['low', 'high'] }
  };

  function provenanceHtml(p) {
    if (!p) return '';
    const scenes = (p.scenes || []).slice(0, 6).map(s => `<code>${esc(s.id)}</code>${s.date ? ` (${esc(s.date)}${s.secondary_date ? ` → ${esc(s.secondary_date)}` : ''})` : ''}`).join('<br>');
    const more = (p.scenes || []).length > 6 ? `<br>… ${p.scenes.length - 6} more` : '';
    return `<div class="prov"><b>Source:</b> ${esc(p.source)}${/fixture/i.test(p.source) ? '<span class="fixture-tag">TEST DATA</span>' : ''}<br>
      <b>Product:</b> ${esc(p.product)}<br><b>Scenes / granules:</b><br>${scenes}${more}<br>
      <b>Processing:</b> ${esc(p.processing)}<br><b>Generated:</b> ${esc(p.generated_at)}${p.notes ? `<br><b>Limits:</b> ${esc(p.notes)}` : ''}</div>`;
  }

  function init({ map, api, onCell }) {
    const state = { meta: null, groups: {}, active: new Set(), risk: null };
    const control = L.control.layers(null, {}, { collapsed: window.innerWidth < 700, position: 'topright' }).addTo(map);
    const legendEl = document.getElementById('layerLegend');

    const cellRect = (bounds, style, html) => L.rectangle(bounds, { weight: 0, fillOpacity: 0.55, ...style }).bindPopup(html, { maxWidth: 320 });

    function buildLst(d, grid) {
      const g = L.layerGroup();
      for (const [id, c] of Object.entries(d.cells)) {
        const b = bounds(grid, id);
        g.addLayer(cellRect(b, { fillColor: ramp(HEAT, c.anomaly_c / 8), fillOpacity: c.anomaly_c > 0 ? 0.6 : 0.25 },
          `<b>${esc(id)}</b> · ${c.lst_c} °C (${c.anomaly_c > 0 ? '+' : ''}${c.anomaly_c} °C vs area median)${c.thermal_anomaly ? ' · <b>thermal anomaly</b>' : ''}<br>${c.n_scenes} clear scene(s)<hr>${provenanceHtml(d.provenance)}`));
      }
      return g;
    }

    function buildInsar(d, grid) {
      const g = L.layerGroup();
      const s = state.meta.layers.insar.summary || {};
      const limit = s.threshold_mm_yr || -10;
      const shade = v => (v >= 0 ? (1 - Math.min(1, v / -limit)) / 3 : v > limit ? 1 / 3 + (v / limit) / 3 : 2 / 3 + Math.min(1, (v - limit) / limit) / 3);
      for (const [id, c] of Object.entries(d.cells)) {
        const strong = c.velocity_mm_yr <= limit;
        const verdict = strong ? `<b>sinking beyond the ±${s.noise_mm_yr ?? Math.abs(limit)} mm/yr noise level</b>` : 'within the noise level — not counted';
        g.addLayer(cellRect(bounds(grid, id), { fillColor: ramp(SINK, shade(c.velocity_mm_yr)), fillOpacity: strong ? 0.75 : 0.18 },
          `<b>${esc(id)}</b> · ${c.velocity_mm_yr} mm/yr line of sight · ${verdict}<br>cumulative ${c.cumulative_mm} mm · coherence ${c.mean_coherence} · ${c.n_pairs} pairs<br>${esc(d.period.start)} to ${esc(d.period.end)}, reference ${esc(d.reference)}<hr>${provenanceHtml(d.provenance)}`));
      }
      return g;
    }

    function buildFirms(d) {
      const g = L.layerGroup();
      for (const p of d.points) {
        g.addLayer(L.circleMarker([p.lat, p.lng], { radius: 3, color: '#ffffff', weight: 1, fillColor: '#111111', fillOpacity: 0.9 })
          .bindPopup(`<b>FIRMS detection</b> ${esc(p.date)} ${esc(p.time || '')} UTC<br>confidence ${esc(p.confidence)} · ${p.frp_mw ?? '?'} MW · ${esc(p.satellite)} ${esc(p.daynight)}<hr>${provenanceHtml(d.provenance)}`, { maxWidth: 320 }));
      }
      return g;
    }

    function buildZones(d) {
      return L.geoJSON(d.features, { style: { color: '#111111', weight: 2.5, dashArray: '6 4', fillColor: '#ffd60a', fillOpacity: 0.2 } })
        .bindPopup(l => `<b>${esc((l.feature.properties || {}).name || 'Fire zone')}</b><hr>${provenanceHtml(d.provenance)}`, { maxWidth: 320 });
    }

    function bounds(grid, id) {
      const m = /^r(\d+)c(\d+)$/.exec(id);
      const s = grid.bbox.south + Number(m[1]) * grid.dlat, w = grid.bbox.west + Number(m[2]) * grid.dlng;
      return [[s, w], [s + grid.dlat, w + grid.dlng]];
    }

    function buildRisk(r) {
      const g = L.layerGroup();
      for (const c of r.cells) {
        g.addLayer(cellRect(c.bounds, { fillColor: ramp(RISK, c.score), fillOpacity: 0.15 + 0.55 * c.score },
          `<b>${esc(c.id)}</b> · ${esc(r.label)}<br>score ${c.score.toFixed(2)} · ${esc(c.breakdown)}<br>${c.reports} report(s) in this cell<br><i>${esc(r.advice)}</i>`));
      }
      return g;
    }

    function legend() {
      const keys = [...state.active];
      legendEl.classList.toggle('hidden', !keys.length);
      legendEl.innerHTML = keys.map(k => {
        const l = LEGEND[k];
        const meta = k === 'risk' ? null : state.meta.layers[k];
        if (meta && !meta.available) return `<div><b>${l.title}</b><span class="na">${esc(meta.reason || NOT_YET)}</span></div>`;
        const p = meta && meta.provenance;
        const src = k === 'risk' ? esc(state.risk ? state.risk.label : '') : `${esc(p.source)} · ${esc((p.generated_at || '').slice(0, 10))}`;
        const bar = l.bar ? `<div class="bar" style="background:${gradient(l.bar)}"></div><div class="ends"><span>${l.ends[0]}</span><span>${l.ends[1]}</span></div>` : `<div><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${l.dot};margin-right:5px"></i>${k === 'firms' ? `${meta.summary.points} point(s)` : `${meta.summary.zones} zone(s)`}</div>`;
        const note = k === 'insar' && meta.summary.noise_mm_yr ? `<div class="src">Faint = within ±${meta.summary.noise_mm_yr} mm/yr noise. Strong = sinking faster than ${meta.summary.threshold_mm_yr} mm/yr (${meta.summary.flagged} cells).</div>` : '';
        return `<div><b>${l.title}</b>${bar}${note}<div class="src">${src} · click a cell for provenance</div></div>`;
      }).join('');
    }

    function add(name, layer, label) {
      state.groups[name] = layer;
      control.addOverlay(layer, label);
    }

    map.on('overlayadd', e => { const k = Object.keys(state.groups).find(n => state.groups[n] === e.layer); if (k) { state.active.add(k); legend(); } });
    map.on('overlayremove', e => { const k = Object.keys(state.groups).find(n => state.groups[n] === e.layer); if (k) { state.active.delete(k); legend(); } });

    async function load() {
      state.meta = await fetch('/api/layers').then(r => r.json());
      const grid = state.meta.grid;
      const builders = { lst: buildLst, insar: buildInsar, firms: buildFirms, fire_zones: buildZones };
      for (const name of ['lst', 'insar', 'firms', 'fire_zones']) {
        const m = state.meta.layers[name];
        const title = LEGEND[name].title;
        if (!m.available) { add(name, L.layerGroup(), `${title} <small class="muted">(not generated yet)</small>`); continue; }
        try {
          const d = await api(`/api/layers/${name}`);
          add(name, builders[name](d, grid), `${title}${/fixture/i.test(m.provenance.source) ? ' <span class="fixture-tag">TEST DATA</span>' : ''}`);
        } catch {
          add(name, L.layerGroup(), `${title} <small class="muted">(could not load)</small>`);
        }
      }
      add('risk', L.layerGroup(), LEGEND.risk.title);
      return state.meta;
    }

    async function refreshRisk() {
      const r = await api('/api/risk');
      state.risk = r;
      const on = map.hasLayer(state.groups.risk);
      const old = state.groups.risk;
      const next = buildRisk(r);
      control.removeLayer(old);
      if (on) map.removeLayer(old);
      state.groups.risk = next;
      control.addOverlay(next, LEGEND.risk.title);
      if (on) next.addTo(map);
      renderPanel(r);
      legend();
      return r;
    }

    function renderPanel(r) {
      document.getElementById('riskLabel').textContent = r.label;
      document.getElementById('riskMode').textContent = r.mode.kind === 'trained' ? `Scores come from the trained model. ${r.advice}.` : `${r.mode.note} Weights: reports ${r.weights.reports}, subsidence ${r.weights.subsidence}, heat ${r.weights.heat}, active fire ${r.weights.firms}, fire zone ${r.weights.fireZone}; missing layers are dropped and the rest re-weighted.`;
      document.getElementById('riskTop').innerHTML = r.top.map(c => `<li data-cell="${esc(c.id)}"><b>${esc(c.id)}</b> · ${c.score.toFixed(2)}<small>${esc(c.breakdown)}</small></li>`).join('') || '<li class="muted">No signal yet</li>';
      document.getElementById('riskLayers').textContent = r.dropped.length ? `Not in the score: ${r.dropped.map(d => d.layer).join(', ')} — ${NOT_YET.toLowerCase()}.` : 'All satellite layers are in the score.';
      document.querySelectorAll('#riskTop [data-cell]').forEach(li => li.onclick = () => {
        const c = r.top.find(x => x.id === li.dataset.cell);
        if (c) { if (!map.hasLayer(state.groups.risk)) state.groups.risk.addTo(map); map.flyTo([c.lat, c.lng], 16, { duration: 0.7 }); if (onCell) onCell(c); }
      });
    }

    return { load, refreshRisk, provenanceHtml, flyToCell: id => {
      const c = state.risk && state.risk.cells.find(x => x.id === id);
      if (c) map.flyTo([c.lat, c.lng], 16, { duration: 0.7 });
    } };
  }

  return { init, provenanceHtml, NOT_YET };
})();
