(() => {
  const $ = id => document.getElementById(id);
  const HZ = { smoke: '💨 Smoke', fire: '🔥 Fire', crack: '⚡ Cracks', subsidence: '🕳️ Sinking', heat: '🌡️ Hot ground', gas: '☁️ Gas' };
  const COLOR = { High: '#111111', Medium: '#f2a900', Low: '#ffe566' };
  const state = { reports: [], priority: [], filter: 'open', open: null, markers: new Map(), rings: [], approvals: [], feed: [], teams: [], autopilot: true, offset: 0, editing: null, hzDraft: null };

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
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  const sat = JBLayers.init({ map, api });
  let riskTimer = null;
  const refreshRisk = () => { clearTimeout(riskTimer); riskTimer = setTimeout(() => sat.refreshRisk().catch(() => {}), 800); };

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
      color: r.urgency === 'High' && !res ? '#ffd60a' : '#111111', weight: 2,
      fillColor: res ? '#bdbdbd' : COLOR[r.urgency], fillOpacity: res ? 0.6 : 0.95
    }).addTo(map);
    m.bindTooltip(`<b>${esc(r.id)}</b> · ${esc(r.locality || 'GPS')}<br>${r.hazards.map(h => HZ[h]).join(', ') || '🎙️ Voice note'}`);
    m.on('click', () => openDetail(r.id));
    state.markers.set(r.id, m);
  }

  function drawRings() {
    state.rings.forEach(r => map.removeLayer(r));
    state.rings = state.priority.filter(p => p.hotspot && p.lat != null).map(p =>
      L.circle([p.lat, p.lng], { radius: 320, color: '#111111', weight: 3, dashArray: '8 6', fill: true, fillColor: '#ffd60a', fillOpacity: 0.12, className: 'pin-hot', interactive: false }).addTo(map));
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
        ${(r.team && r.status !== 'Resolved') || (r.escalated && r.status !== 'Resolved') ? `<div class="meta">${r.team && r.status !== 'Resolved' ? `<span class="team-tag">🚒 ${esc(r.team.name)}</span>` : ''}${r.escalated && r.status !== 'Resolved' ? '<span class="esc-tag">⬆️ Escalated to senior officer</span>' : ''}</div>` : ''}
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
    state.hzDraft = new Set(r.hazards);
    renderHzEdit();
    $('tkTeam').textContent = r.team && r.status !== 'Resolved' ? `🚒 ${r.team.name} from ${r.team.base}` : 'No field team assigned';
    loadTicketActions(id);
    loadEvidence(id);
    $('groundEvt').classList.toggle('hidden', r.status !== 'Resolved');
    $('drawer').classList.remove('hidden');
    if (r.lat != null) map.flyTo(jitter(r), 15, { duration: 0.6 });
  }

  function renderHzEdit() {
    $('hzEdit').innerHTML = Object.entries(HZ).map(([k, label]) => `<button class="chip toggle ${state.hzDraft.has(k) ? 'on' : ''}" data-hz="${k}">${label}</button>`).join('');
    $('hzEdit').querySelectorAll('[data-hz]').forEach(b => b.onclick = () => {
      const k = b.dataset.hz;
      state.hzDraft.has(k) ? state.hzDraft.delete(k) : state.hzDraft.add(k);
      renderHzEdit();
    });
  }

  async function loadTicketActions(id) {
    try {
      const acts = await api(`/api/reports/${encodeURIComponent(id)}/actions`);
      if (state.open !== id) return;
      $('tkActions').innerHTML = acts.slice(0, 12).map(actionItem).join('') || '<li class="muted">No agent actions yet</li>';
    } catch {}
  }

  async function loadEvidence(id) {
    $('tkSat').innerHTML = '<span class="muted">Checking satellite layers…</span>';
    try {
      const ev = await api(`/api/reports/${encodeURIComponent(id)}/evidence`);
      if (state.open !== id) return;
      const items = ev.items.map(i => `<div class="sat-item ${i.relevant ? 'rel' : ''}">${esc(i.text)}${i.relevant ? ' · <b>matches the reported hazard</b>' : ' · <span class="muted">not the reported hazard, no priority boost</span>'}${i.fixture ? '<span class="fixture-tag">TEST DATA</span>' : ''}
        <details><summary>Provenance</summary>${JBLayers.provenanceHtml(i.provenance)}</details></div>`).join('');
      const missing = ev.missing.length ? `<div class="sat-missing">${ev.missing.map(m => `${esc(m.label)}: ${esc(m.reason)}`).join('<br>')}</div>` : '';
      const none = !ev.items.length && ev.missing.length < 4 ? '<div class="sat-missing">No satellite sign within 300 m in the generated layers.</div>' : '';
      $('tkSat').innerHTML = `${ev.agree ? `<div class="sat-agree">🛰️ Residents and satellite agree · +${ev.boost} urgency points</div>` : ''}${items}${none}${missing}
        <div class="sat-missing">Weights within ${ev.radius_m} m: heat ${ev.weights.thermal}, subsidence ${ev.weights.subsidence}, FIRMS ${ev.weights.firms}, fire zone ${ev.weights.fireZone}, max +${ev.max_boost}. Resident hears: “${esc(ev.spoken.en)}”</div>`;
      $('groundList').innerHTML = ev.groundEvents.map(e => `📌 ${esc(e.type)} confirmed · cell ${esc(e.cell || 'outside grid')} · ${ago(e.created_at)}`).join('<br>');
    } catch (e) {
      $('tkSat').innerHTML = `<span class="muted">${esc(e.message)}</span>`;
    }
  }

  async function confirmGround() {
    const id = state.open;
    const type = $('groundType').value;
    if (!confirm(`Confirm a real ${type} event on ${id}? This becomes a training label for the risk model.`)) return;
    try {
      const out = await api(`/api/reports/${id}/ground-event`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type }) });
      flash(`Saved. ${out.events} of ${out.need} labelled events needed for a trained risk model.`);
      loadEvidence(id);
      refreshRisk();
    } catch (e) { alert(e.message); }
  }

  async function saveHazards() {
    const id = state.open;
    $('saveHz').disabled = true;
    try {
      const out = await api(`/api/reports/${id}/hazards`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hazards: [...state.hzDraft] }) });
      flash(`Saved. ${out.corrections} correction${out.corrections === 1 ? '' : 's'} ready for retraining.`);
    } catch (e) { alert(e.message); }
    $('saveHz').disabled = false;
  }

  function flash(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  const ICON = {
    triage: '🧭', merge: '🔗', acknowledge: '📥', 'checkin-scheduled': '⏰', 'propose-team': '🚒', plan: '📋', review: '🔎', 'warn-area': '📢',
    'auto-approved': '🤖', approved: '✅', rejected: '⛔', escalate: '⬆️', 'assign-team': '🚒', 'release-team': '🟢', 'checkin-due': '❓',
    'checkin-answer': '🗣️', reopen: '↩️', close: '✔️', corrected: '✎', 'no-team': '⚠️', barricade: '🚧', rescore: '📈', autopilot: '🤖', retrain: '🧠',
    satellite: '🛰️', 'propose-inspection': '🛰️', inspect: '🔭', 'ground-event': '📌'
  };

  function actionItem(a) {
    return `<li class="act ${a.mode === 'needs-approval' ? 'needs' : ''}" data-id="${esc(a.report_id || '')}">
      <span class="ic">${ICON[a.type] || '•'}</span>
      <div><div class="act-top">${a.report_id ? `<b>${esc(a.report_id)}</b> · ` : ''}<span>${esc(a.type)}</span>
        ${a.mode === 'needs-approval' ? `<span class="mode">${esc(a.status === 'pending' ? 'needs approval' : a.status)}</span>` : ''}
        ${a.corrected ? '<span class="corr">✎ corrected by officer</span>' : ''}<small>${ago(a.created_at)}</small></div>
      <div class="act-reason">${esc(a.reason)}</div></div></li>`;
  }

  function renderFeed() {
    $('feed').innerHTML = state.feed.slice(0, 80).map(actionItem).join('') || '<li class="muted">The agent has not done anything yet. Send a report from the resident app.</li>';
    $('feed').querySelectorAll('.act[data-id]').forEach(li => { if (li.dataset.id) li.onclick = () => openDetail(li.dataset.id); });
  }

  const serverNow = () => Date.now() + state.offset;
  const clock = ms => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function countdown(a) {
    if (a.status === 'escalated') return { cls: 'esc', text: '⬆️ Escalated to senior officer — still needs your decision' };
    if (a.kind === 'review') return { cls: '', text: '🔎 Needs your review — the agent is not sure' };
    if (a.kind === 'inspect') return { cls: '', text: '🛰️ Waiting for you — inspections never auto-approve' };
    if (!a.due_at) return { cls: '', text: '⏸ Waiting for you (autopilot off)' };
    const left = Date.parse(a.due_at) - serverNow();
    return a.kind === 'plan'
      ? { cls: 'esc', text: `Escalates in ${clock(left)}` }
      : { cls: 'auto', text: `Auto-approves in ${clock(left)}` };
  }

  function renderApprovals() {
    const list = state.approvals;
    $('approvalsWrap').classList.toggle('hidden', !list.length);
    $('approvalCount').textContent = list.length;
    $('approvals').innerHTML = list.map(a => {
      const r = a.report || {};
      const editing = state.editing === a.id;
      const c = countdown(a);
      const top = a.kind === 'inspect'
        ? `<b>🛰️ ${esc(a.plan.cell)}${a.plan.near ? ` · near ${esc(a.plan.near)}` : ''}</b><span class="urg Medium">risk ${Number(a.plan.score).toFixed(2)}</span>`
        : `<b>${esc(r.id)} · ${esc(r.locality || 'GPS')}</b><span class="urg ${esc(r.urgency)}">${esc(r.urgency)}</span>`;
      return `<div class="appr ${a.kind} ${a.status}" data-ap="${a.id}">
        <div class="appr-top">${top}</div>
        <div class="appr-kind">${a.kind === 'plan' ? '📋 Action plan' : a.kind === 'team' ? '🚒 Send nearest team' : a.kind === 'inspect' ? '🔭 Pre-emptive inspection (no ticket yet)' : '🔎 Review'}</div>
        ${a.plan.steps ? `<ul class="steps">${a.plan.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
        ${a.plan.by === 'gemini' ? `<p class="plan-ai">✨ ${esc(a.plan.text)}</p>` : ''}
        <p class="appr-reason">${esc(a.reason)}</p>
        <p class="appr-plan-by">${a.kind === 'review' || a.kind === 'inspect' ? '' : a.plan.by === 'gemini' ? 'Plan written by Gemini' : `Plan from template${state.planWriter && state.planWriter.startsWith('template') ? ' (GEMINI_API_KEY not set)' : ''}`}</p>
        <div class="cd ${c.cls}" data-cd="${a.id}">${esc(c.text)}</div>
        ${editing ? `<div class="edit-row">
          <select data-team>${state.teams.map(t => `<option value="${esc(t.id)}" ${t.id === a.plan.team_id ? 'selected' : ''} ${t.available || t.id === a.plan.team_id ? '' : 'disabled'}>${esc(t.name)} · ${esc(t.base)}${t.available ? '' : ' (busy)'}</option>`).join('')}</select>
          <input data-note placeholder="Note (optional)">
          <button class="btn ok small" data-act="edit">Approve edited</button></div>` : ''}
        <div class="appr-btns">
          <button class="btn ok small" data-act="approve">✅ Approve</button>
          ${a.kind === 'review' ? `<button class="btn ghost small" data-act="open">Open ticket</button>` : `<button class="btn ghost small" data-act="toggle-edit">✎ Edit</button>`}
          <button class="btn ghost small danger" data-act="reject">${a.kind === 'review' ? 'Dismiss' : '⛔ Reject'}</button>
        </div></div>`;
    }).join('');
    $('approvals').querySelectorAll('.appr').forEach(card => {
      const id = Number(card.dataset.ap);
      card.querySelectorAll('[data-act]').forEach(b => b.onclick = e => { e.stopPropagation(); act(id, b.dataset.act, card); });
      card.querySelector('.appr-top').onclick = () => {
        const a = state.approvals.find(x => x.id === id);
        if (a && a.kind === 'inspect') map.flyTo([a.plan.lat, a.plan.lng], 16, { duration: 0.7 });
        else if (a) openDetail(a.report_id);
      };
    });
  }

  function tickCountdowns() {
    for (const a of state.approvals) {
      const el = document.querySelector(`[data-cd="${a.id}"]`);
      if (el) el.textContent = countdown(a).text;
    }
  }

  async function act(id, what, card) {
    if (what === 'toggle-edit') { state.editing = state.editing === id ? null : id; renderApprovals(); return; }
    if (what === 'open') { const a = state.approvals.find(x => x.id === id); if (a) openDetail(a.report_id); return; }
    const body = { decision: what };
    if (what === 'edit') { body.teamId = card.querySelector('[data-team]').value; body.note = card.querySelector('[data-note]').value.trim(); }
    if (what === 'reject') { const note = prompt('Reason for rejecting (optional)'); if (note === null) return; body.note = note; }
    card.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      await api(`/api/approvals/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      state.editing = null;
      await loadAgent();
    } catch (e) { alert(e.message); renderApprovals(); }
  }

  function upsertApproval(a) {
    const open = ['pending', 'escalated'].includes(a.status);
    state.approvals = state.approvals.filter(x => x.id !== a.id);
    if (open) state.approvals.unshift(a);
    state.approvals.sort((x, y) => (x.status === 'escalated' ? -1 : 0) - (y.status === 'escalated' ? -1 : 0) || y.id - x.id);
    renderApprovals();
  }

  function renderAutopilot() {
    const b = $('autopilotBtn');
    b.classList.toggle('on', state.autopilot);
    b.textContent = state.autopilot ? '🤖 Autopilot on' : '⏸ Autopilot off';
  }

  async function loadAgent() {
    const [ap, feed] = await Promise.all([api('/api/approvals'), api('/api/agent/feed')]);
    state.offset = Date.parse(ap.serverNow) - Date.now();
    state.approvals = ap.open;
    state.teams = ap.teams;
    state.autopilot = ap.autopilot;
    state.feed = feed.actions;
    renderApprovals();
    renderFeed();
    renderAutopilot();
  }

  async function retrain() {
    $('trainModal').classList.remove('hidden');
    $('trainBody').innerHTML = '<p>Training on the hand-written sentences plus your hazard corrections… this takes about 10 seconds.</p>';
    $('trainClose').disabled = true;
    try {
      const r = await api('/api/model/retrain', { method: 'POST' });
      const row = (name, b, a) => `<tr><td>${name}</td><td>${b.exact}/${b.total} · F1 ${b.f1}</td><td>${a.exact}/${a.total} · F1 ${a.f1}</td></tr>`;
      $('trainBody').innerHTML = `<p>Trained on <b>${r.trainedOn}</b> sentences including <b>${r.corrections}</b> officer correction${r.corrections === 1 ? '' : 's'} in ${(r.ms / 1000).toFixed(1)} s. The new model is live — no restart needed.</p>
        <table class="evt"><tr><th>On the 30 held-out sentences</th><th>Before</th><th>After</th></tr>
        ${row('Rules + model (what the app uses)', r.before.combined, r.after.combined)}
        ${row('Trained model alone', r.before.modelOnly, r.after.modelOnly)}
        ${row('Keyword rules alone', r.before.rulesOnly, r.after.rulesOnly)}</table>
        <p class="muted">The held-out sentences never change, so a small set of corrections may not move these numbers. Corrections mostly help on phrasing like the reports you fixed.</p>`;
    } catch (e) {
      $('trainBody').innerHTML = `<p style="color:var(--high)">Training failed: ${esc(e.message)}</p>`;
    }
    $('trainClose').disabled = false;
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
      const keepStatus = $('statusSel').value;
      openDetail(r.id);
      $('noteBox').value = keepNote;
      $('statusSel').value = keepStatus;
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
    bar.innerHTML = `<span>⚠️ Hotspot alert: ${esc(a.reports)} reports from <b>${esc(a.locality)}</b> in the last ${esc(a.hours)} hours</span><span><button id="alertGo">Show on map</button> <button id="alertX">Dismiss</button></span>`;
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
    refreshRisk();
  }

  function connect() {
    const es = new EventSource(`/api/stream?role=officer&pin=${encodeURIComponent(getPin())}`);
    es.addEventListener('alert', e => showAlert(JSON.parse(e.data)));
    es.addEventListener('reset', () => { $('alertBar').classList.add('hidden'); loadAll(); loadAgent(); });
    es.addEventListener('agent:action', e => {
      const a = JSON.parse(e.data);
      state.feed.unshift(a);
      renderFeed();
      if (a.report_id && state.open === a.report_id) loadTicketActions(a.report_id);
    });
    es.addEventListener('approval:new', e => {
      upsertApproval(JSON.parse(e.data));
      document.title = '✋ Approval needed · Jharia Bol';
      setTimeout(() => { document.title = 'Jharia Bol — Officer dashboard'; }, 6000);
    });
    es.addEventListener('approval:updated', e => {
      const a = JSON.parse(e.data);
      upsertApproval(a);
      if (a.status === 'escalated') speakAlert(`${a.report_id} senior officer ko escalate kar diya gaya hai.`);
    });
    es.addEventListener('autopilot', e => { state.autopilot = JSON.parse(e.data).on; renderAutopilot(); loadAgent(); });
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
    es.addEventListener('priority', e => { state.priority = JSON.parse(e.data); renderPriority(); refreshRisk(); });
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
  $('saveHz').onclick = saveHazards;
  $('groundBtn').onclick = confirmGround;
  $('askNow').onclick = async () => {
    try { await api(`/api/reports/${state.open}/checkin/ask`, { method: 'POST' }); flash('Question sent to the resident’s ticket screen'); } catch (e) { alert(e.message); }
  };
  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    $('tab-tickets').classList.toggle('hidden', b.dataset.tab !== 'tickets');
    $('tab-feed').classList.toggle('hidden', b.dataset.tab !== 'feed');
  });
  $('autopilotBtn').onclick = async () => {
    try {
      const out = await api('/api/agent/autopilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !state.autopilot }) });
      state.autopilot = out.autopilot;
      renderAutopilot();
    } catch (e) { alert(e.message); }
  };
  $('retrainBtn').onclick = retrain;
  $('trainClose').onclick = () => $('trainModal').classList.add('hidden');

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
    const a = health.agent || {};
    state.planWriter = a.planWriter || '';
    $('agentMode').textContent = `🤖 Agent: auto-approve after ${a.autoApproveMin} min · escalate after ${a.escalateMin} min${a.scale > 1 ? ` · demo clock ×${a.scale}` : ''} · plans by ${a.planWriter}`;
    await sat.load().catch(() => {});
    await loadAll();
    await loadAgent();
    connect();
    setInterval(() => { renderList(); renderStats(); }, 60000);
    setInterval(tickCountdowns, 1000);
  })();
})();
