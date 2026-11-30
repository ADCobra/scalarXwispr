(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = { lst: '🌡️', insar: '🕳️', firms: '🔥', fire_zones: '⬛' };

  function dates(l) {
    const period = (l.summary || {}).period;
    if (period && period.start) return period.start === period.end ? period.start : `${period.start} to ${period.end}`;
    const d = (l.provenance.scenes || []).flatMap(s => [s.date, s.secondary_date]).filter(Boolean).sort();
    return d.length ? (d[0] === d[d.length - 1] ? d[0] : `${d[0]} to ${d[d.length - 1]}`) : '';
  }

  function badge(l) {
    if (!l.available) return { cls: 'none', text: 'Not generated yet' };
    if (/fixture/i.test(l.provenance.source)) return { cls: 'test', text: 'Test data' };
    return { cls: 'real', text: 'Real data' };
  }

  function detail(l) {
    if (!l.available) return esc(l.reason);
    const s = l.summary || {};
    const extra = l.name === 'lst' ? `${s.anomalies} hot cells (≥ +${s.threshold_c} °C)`
      : l.name === 'insar' ? `${s.flagged ?? '?'} cells sinking faster than ${s.threshold_mm_yr} mm/yr (noise ±${s.noise_mm_yr ?? '?'} mm/yr)`
      : l.name === 'firms' ? `${s.points} fire detections`
      : `${s.zones} zones`;
    return `${esc(l.provenance.source)} · ${esc(dates(l))} · ${esc(extra)}`;
  }

  fetch('/api/layers').then(r => r.json()).then(meta => {
    const list = Object.values(meta.layers);
    document.getElementById('dataList').innerHTML = list.map(l => {
      const b = badge(l);
      return `<div class="data-row ${l.available ? '' : 'off'}"><span class="ic">${ICON[l.name]}</span><div><b>${esc(l.label)}</b><small>${detail(l)}</small></div><em class="badge ${b.cls}">${b.text}</em></div>`;
    }).join('') + '<div class="data-row"><span class="ic">🗣️</span><div><b>Resident reports</b><small>The 20 sample reports are made up for the demo; every new report you send is real input.</small></div><em class="badge real">Live</em></div>';
    for (const el of document.querySelectorAll('.src[data-layer]')) {
      const l = meta.layers[el.dataset.layer];
      const b = badge(l);
      const tag = el.querySelector('.badge');
      tag.className = `badge ${b.cls}`;
      tag.textContent = b.text;
    }
  }).catch(() => {
    document.getElementById('dataList').innerHTML = '<p class="muted">Could not reach the server.</p>';
  });
})();
