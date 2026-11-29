(() => {
  const $ = id => document.getElementById(id);
  const HZ = { smoke: '💨 Smoke', fire: '🔥 Fire', crack: '⚡ Cracks', subsidence: '🕳️ Sinking', heat: '🌡️ Hot ground', gas: '☁️ Gas' };
  const COLOR = { High: '#c92a2a', Medium: '#e8590c', Low: '#e0a800' };
  const state = { reports: [], priority: [], filter: 'open', open: null, markers: new Map(), rings: [] };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = iso => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  };
  const getPin = () => sessionStorage.getItem('jb-pin') || '';
  function askPin(message) {
    return new Promise(resolve => {
      $('pinModal').classList.remove('hidden');
      $('pinErr').textContent = message || '';
      $('pinInput').value = '';
      setTimeout(() => $('pinInput').focus(), 50);
      const go = () => {
        sessionStorage.setItem('jb-pin', $('pinInput').value.trim());
        $('pinModal').classList.add('hidden');
        resolve();
      };
      $('pinGo').onclick = go;
      $('pinInput').onkeydown = e => { if (e.key === 'Enter') go(); };
    });
  }
  const api = async (url, opts = {}, retried = false) => {
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), 'x-officer-pin': getPin() } });
    if (res.status === 401) {
      await askPin(getPin() ? 'Wrong PIN, try again' : '');
      return api(url, opts, true);
    }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    return res.json();
  };

  const waitInfo = r => {
    if (r.status === 'Resolved') return null;
    const h = (Date.now() - new Date(r.created_at)) / 36e5;
    const late = r.status === 'New' && ((r.urgency === 'High' && h > 6) || h > 24);
    const label = h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.round(h)}h`;
    return { late, text: r.status === 'New' ? `⏱ waiting ${label}` : `🚒 team sent · ${label} since report` };
  };

  const map = L.map('map').setView([23.735, 86.415], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);

  function jitter(r) {
    let h = 0;
    for (const c of r.id) h = (h * 31 + c.charCodeAt(0)) % 9973;
    return [r.lat + ((h % 13) - 6) * 0.00035, r.lng + ((Math.floor(h / 13) % 13) - 6) * 0.00035];
  }

  function drawPin(r) {
    if (r.lat == null) return;
    const old = state.markers.get(r.id);
    if (old) map.removeLayer(old);
    const res = r.status === 'Resolved';
    const m = L.circleMarker(jitter(r), {
      radius: 7 + Math.min(r.reporters - 1, 4) * 2,
      color: '#fff', weight: 2,
      fillColor: res ? '#adb5bd' : COLOR[r.urgency], fillOpacity: res ? 0.6 : 0.9
    }).addTo(map);
    m.bindTooltip(`<b>${esc(r.id)}</b> · ${esc(r.locality || 'GPS')}<br>${r.hazards.map(h => HZ[h]).join(', ') || '🎙️ Voice note'}`);
    m.on('click', () => openDetail(r.id));
    state.markers.set(r.id, m);
  }

  function drawRings() {
    state.rings.forEach(r => map.removeLayer(r));
    state.rings = state.priority.filter(p => p.hotspot && p.lat != null).map(p =>
      L.circle([p.lat, p.lng], { radius: 320, color: '#c92a2a', weight: 2, dashArray: '6 6', fill: true, fillOpacity: 0.05, className: 'pin-hot' }).addTo(map));
  }

  function renderPriority() {
    $('priority').innerHTML = state.priority.slice(0, 3).map(p => `
      <li data-loc="${esc(p.locality)}">
        <div><div class="pname">${esc(p.locality)}${p.hotspot ? '<span class="hot">HOTSPOT</span>' : ''}</div><div class="preason">${esc(p.reason)}</div></div>
        <div class="pscore">${p.score.toFixed(1)}</div>
      </li>`).join('') || '<li><div></div><div class="preason">No open reports</div></li>';
    $('priority').querySelectorAll('li[data-loc]').forEach(li => li.onclick = () => {
      const p = state.priority.find(x => x.locality === li.dataset.loc);
      if (p && p.lat != null) map.flyTo([p.lat, p.lng], 15, { duration: 0.8 });
    });
    drawRings();
  }

  function renderStats() {
    const open = state.reports.filter(r => r.status !== 'Resolved');
    const day = state.reports.filter(r => Date.now() - new Date(r.created_at) < 864e5);
    const overdue = open.filter(r => (waitInfo(r) || {}).late).length;
    const stats = [
      [open.length, 'open'], [open.filter(r => r.urgency === 'High').length, 'high urgency'],
      [overdue, 'overdue'], [day.length, 'last 24 h']
    ];
    $('stats').innerHTML = stats.map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
  }

  function visible() {
    const f = state.filter;
    const rank = { High: 0, Medium: 1, Low: 2 };
    return state.reports
      .filter(r => f === 'all' || (f === 'open' ? r.status !== 'Resolved' : r.status === f))
      .sort((a, b) => (f === 'open' ? rank[a.urgency] - rank[b.urgency] : 0) || new Date(b.created_at) - new Date(a.created_at));
  }

  function renderList(flashId) {
    $('list').innerHTML = visible().map(r => {
      const w = waitInfo(r);
      return `
      <li class="item ${r.urgency} ${r.status === 'Resolved' ? 'res' : ''} ${w && w.late ? 'overdue' : ''} ${r.id === flashId ? 'flash' : ''}" data-id="${esc(r.id)}">
        <div class="item-top"><b>${esc(r.id)} · ${esc(r.locality || '📍 GPS')}</b><span class="urg ${r.urgency}">${r.urgency}</span></div>
        <p>${r.has_audio ? '🎙️ ' : ''}${esc(r.transcript)}</p>
        <div class="meta">${w ? `<span class="wait ${w.late ? 'late' : ''}">${w.text}${w.late ? ' · OVERDUE' : ''}</span> · ` : '✅ resolved · '}${r.hazards.map(h => HZ[h]).join(' · ') || 'Voice note'}${r.reporters > 1 ? ` · 👥 ${r.reporters}` : ''}</div>
      </li>`;
    }).join('');
    $('list').querySelectorAll('.item').forEach(li => li.onclick = () => openDetail(li.dataset.id));
  }

  function openDetail(id) {
    const r = state.reports.find(x => x.id === id);
    if (!r) return;
    state.open = id;
    const extra = r.extra_transcripts.map(e => `<div class="quote">“${esc(e.text)}”<small>${ago(e.at)}</small></div>`).join('');
    $('detail').innerHTML = `
      <h2 style="margin:0 0 6px">${esc(r.id)} <span class="urg ${r.urgency}">${r.urgency}</span></h2>
      <p class="muted" style="margin:0">${esc([r.locality, r.landmark].filter(Boolean).join(' · ') || `${r.lat?.toFixed(4)}, ${r.lng?.toFixed(4)}`)} · ${ago(r.created_at)} · ${esc(r.language)}</p>
      <h3>What residents said ${r.reporters > 1 ? `(${r.reporters} reports, merged)` : ''}</h3>
      <div class="quote">“${esc(r.transcript)}”<small>${ago(r.created_at)}</small></div>
      ${extra}
      ${r.has_audio ? `<audio controls src="/api/reports/${esc(r.id)}/audio?pin=${encodeURIComponent(getPin())}" style="width:100%;margin-top:6px"></audio>` : ''}
      <h3>Detected</h3>
      <div class="chips">${r.hazards.map(h => `<span class="chip hz">${HZ[h]}</span>`).join('') || '<span class="muted">Listen to the voice note</span>'}
      ${r.people_at_risk.map(p => `<span class="chip">near ${esc(p)}</span>`).join('')}</div>`;
    $('statusSel').value = r.status;
    $('noteBox').value = r.officer_note || '';
    $('drawer').classList.remove('hidden');
    if (r.lat != null) map.flyTo(jitter(r), 15, { duration: 0.6 });
  }

  async function save() {
    const id = state.open;
    $('saveBtn').disabled = true;
    try {
      await api(`/api/reports/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: $('statusSel').value, officer_note: $('noteBox').value.trim() }) });
      $('drawer').classList.add('hidden');
      state.open = null;
    } catch (e) { alert(e.message); }
    $('saveBtn').disabled = false;
  }

  function upsert(r, flash) {
    const i = state.reports.findIndex(x => x.id === r.id);
    if (i >= 0) state.reports[i] = r; else state.reports.unshift(r);
    drawPin(r);
    renderStats();
    renderList(flash ? r.id : null);
    if (state.open === r.id && $('drawer').classList.contains('hidden') === false) {
      const keepNote = $('noteBox').value;
      openDetail(r.id);
      $('noteBox').value = keepNote;
    }
  }

  let voiceAlerts = false;
  function speakAlert(text) {
    if (!voiceAlerts || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find(x => x.lang === 'hi-IN');
    if (v) u.voice = v;
    u.lang = v ? 'hi-IN' : 'en-IN';
    speechSynthesis.speak(u);
  }

  function showAlert(a) {
    const bar = $('alertBar');
    bar.innerHTML = `<span>🚨 Hotspot alert: ${esc(a.reports)} reports from <b>${esc(a.locality)}</b> in the last ${esc(a.hours)} hours</span><span><button id="alertGo">Show on map</button> <button id="alertX">Dismiss</button></span>`;
    bar.classList.remove('hidden');
    $('alertX').onclick = () => bar.classList.add('hidden');
    $('alertGo').onclick = () => {
      const p = state.priority.find(x => x.locality === a.locality);
      if (p && p.lat != null) map.flyTo([p.lat, p.lng], 15, { duration: 0.8 });
    };
    speakAlert(`Alert. ${a.locality} se pichhle ${a.hours} ghante mein ${a.reports} reports aayi hain. Team bhejne par vichaar karein.`);
  }

  async function loadAll() {
    [state.reports, state.priority] = await Promise.all([api('/api/reports'), api('/api/priority')]);
    state.markers.forEach(m => map.removeLayer(m));
    state.markers.clear();
    state.reports.forEach(drawPin);
    renderPriority();
    renderStats();
    renderList();
  }

  function connect() {
    const es = new EventSource(`/api/stream?role=officer&pin=${encodeURIComponent(getPin())}`);
    es.addEventListener('alert', e => showAlert(JSON.parse(e.data)));
    es.addEventListener('reset', () => { $('alertBar').classList.add('hidden'); loadAll(); });
    es.onopen = () => { $('liveDot').classList.add('on'); $('liveText').textContent = 'live'; };
    es.onerror = () => { $('liveDot').classList.remove('on'); $('liveText').textContent = 'reconnecting…'; };
    es.addEventListener('report:new', e => {
      const r = JSON.parse(e.data);
      upsert(r, true);
      if (r.lat != null) map.flyTo(jitter(r), 14, { duration: 0.8 });
      try { new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=').play(); } catch {}
      document.title = `🔴 New report · Jharia Bol`;
      setTimeout(() => { document.title = 'Jharia Bol — Officer dashboard'; }, 6000);
    });
    es.addEventListener('report:updated', e => upsert(JSON.parse(e.data), true));
    es.addEventListener('priority', e => { state.priority = JSON.parse(e.data); renderPriority(); });
  }

  $('filters').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    state.filter = b.dataset.f;
    document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('active', x === b));
    renderList();
  });
  $('closeDrawer').onclick = () => { $('drawer').classList.add('hidden'); state.open = null; };
  $('drawer').onclick = e => { if (e.target.id === 'drawer') $('closeDrawer').onclick(); };
  $('saveBtn').onclick = save;

  $('voiceAlerts').onclick = () => {
    voiceAlerts = !voiceAlerts;
    $('voiceAlerts').classList.toggle('on', voiceAlerts);
    $('voiceAlerts').textContent = voiceAlerts ? '🔊 Voice alerts on' : '🔇 Voice alerts off';
    if (voiceAlerts) speakAlert('Voice alerts chalu hain.');
  };
  $('resetBtn').onclick = async () => {
    if (!confirm('Reset all reports back to the 20 sample reports?')) return;
    await api('/api/admin/reset', { method: 'POST' });
  };

  (async () => {
    const health = await fetch('/api/health').then(r => r.json()).catch(() => ({}));
    if (health.demoReset) $('resetBtn').classList.remove('hidden');
    if (health.pinRequired && !getPin()) await askPin();
    if (health.pinRequired) await api('/api/officer/check', { method: 'POST' });
    await loadAll();
    connect();
    setInterval(() => { renderList(); renderStats(); }, 60000);
  })();
})();
