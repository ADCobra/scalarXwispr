(() => {
  const KEY = 'jb-queue';
  const MINE = 'jb-mine';
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const listeners = new Set();
  let flushing = false;

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

  async function post(payload) {
    const res = await fetch('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (res.status >= 500) throw new Error(`server ${res.status}`);
    const data = await res.json();
    if (!res.ok) { const e = new Error(data.error || 'rejected'); e.fatal = true; throw e; }
    return data;
  }

  function remember(report) {
    const mine = read(MINE).filter(m => m.id !== report.id);
    mine.unshift({ id: report.id, hazards: report.hazards, locality: report.locality, at: report.created_at });
    write(MINE, mine.slice(0, 10));
  }

  async function submit(payload) {
    payload = { ...payload, clientId: payload.clientId || uid(), createdAt: payload.createdAt || new Date().toISOString() };
    if (!navigator.onLine) return enqueue(payload);
    try {
      const data = await post(payload);
      remember(data.report);
      return { queued: false, ...data };
    } catch (e) {
      if (e.fatal) throw e;
      return enqueue(payload);
    }
  }

  function enqueue(payload) {
    const q = read(KEY);
    q.push(payload);
    write(KEY, q);
    emit({ type: 'queued', pending: q.length });
    return { queued: true, pending: q.length };
  }

  async function flush() {
    if (flushing || !navigator.onLine) return;
    const q = read(KEY);
    if (!q.length) return;
    flushing = true;
    const left = [];
    for (const item of q) {
      try {
        const data = await post(item);
        remember(data.report);
        emit({ type: 'sent', ...data });
      } catch (e) {
        if (!e.fatal) left.push(item);
      }
    }
    write(KEY, left);
    flushing = false;
    emit({ type: 'flushed', pending: left.length });
  }

  function emit(ev) { listeners.forEach(fn => fn(ev)); }

  window.addEventListener('online', () => { emit({ type: 'online' }); flush(); });
  window.addEventListener('offline', () => emit({ type: 'offline', pending: read(KEY).length }));
  setInterval(flush, 15000);

  window.ReportQueue = {
    submit, flush,
    pending: () => read(KEY).length,
    mine: () => read(MINE),
    on: fn => listeners.add(fn)
  };
})();
