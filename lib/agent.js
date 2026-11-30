const policy = require('./policy');
const checkin = require('./checkin');
const urgency = require('./urgency');
const geo = require('./geo');
const teams = require('./teams');

const MIN = 60000;
const TEAM_CHECKIN_MIN = 120;
const WARN_COOLDOWN_MIN = 60;
const OPEN = ['pending', 'escalated'];
const INSPECT_MIN_SCORE = 0.35;
const INSPECT_MAX_OPEN = 3;
const INSPECT_COOLDOWN_MIN = 1440;
const isCell = id => String(id || '').startsWith('CELL:');
const BUMP = { Low: 'Medium', Medium: 'High', High: 'High' };

function createAgent(opts) {
  const { db, broadcast = () => {}, now = Date.now, scale = 1, autoApproveMin = 30, escalateMin = 15, checkinMin = 1440, writePlan = async () => null } = opts;
  const iso = () => new Date(now()).toISOString();
  const later = mins => new Date(now() + (mins * MIN) / scale).toISOString();
  const warned = new Map();

  const autopilot = () => db.setting('autopilot', true);

  function log(reportId, type, reason, extra = {}) {
    const a = db.addAction({ report_id: reportId, type, reason, created_at: iso(), ...extra });
    broadcast('agent:action', a);
    return a;
  }

  function pushReport(id) {
    const r = db.get(id);
    if (r) broadcast('report:updated', r, { ticket: id });
    return r;
  }

  function facts(report, ctx = {}) {
    const since = now() - geo.ALERT_WINDOW_H * 36e5;
    let recent = 0;
    if (report.locality) {
      for (const r of db.list()) {
        if (r.locality !== report.locality || r.status === 'Resolved') continue;
        recent += [r.created_at, ...r.extra_transcripts.map(e => e.at)].filter(t => Date.parse(t) >= since).length;
      }
    }
    return {
      urgency: report.urgency, hazards: report.hazards, people: report.people_at_risk, reporters: report.reporters,
      recent, hotspot: recent >= geo.ALERT_MIN_REPORTS, confidence: report.confidence ?? 1, voiceNote: report.has_audio,
      merged: !!ctx.merged, reopened: !!ctx.reopened, worse: !!ctx.worse, windowHours: geo.ALERT_WINDOW_H
    };
  }

  function scheduleCheckin(report, mins, kind = 'progress') {
    const pending = db.checkins(report.id).find(c => c.status === 'scheduled' && c.kind === kind);
    if (pending) return pending;
    const c = db.addCheckin({ report_id: report.id, kind, due_at: later(mins), created_at: iso() });
    const hours = mins >= 60 ? `${Math.round(mins / 60)}h` : `${mins} min`;
    log(report.id, 'checkin-scheduled', `Will ask the resident how it looks in ${hours}${scale !== 1 ? ` (demo clock ×${scale})` : ''}`);
    return c;
  }

  function warnArea(report, why) {
    if (!report.locality) return false;
    const last = warned.get(report.locality);
    if (last && now() - last < (WARN_COOLDOWN_MIN * MIN) / scale) return false;
    warned.set(report.locality, now());
    broadcast('area:warning', { locality: report.locality, report_id: report.id, text: checkin.warning(report.locality), at: iso() }, { locality: report.locality, exclude: report.id });
    log(report.id, 'warn-area', `Warned residents with open tickets in ${report.locality}: ${why}`);
    return true;
  }

  function propose(report, kind, plan, reason, { due = null, status = 'pending' } = {}) {
    const ap = db.addApproval({ report_id: report.id, kind, plan, reason, status, due_at: due, created_at: iso() });
    const wait = kind === 'inspect' ? 'needs officer approval'
      : kind === 'review' ? 'officer review needed'
      : kind === 'plan' ? (status === 'escalated' ? 'escalated to senior officer' : `needs officer approval, escalates in ${escalateMin} min`)
      : due ? `auto-approves in ${autoApproveMin} min if no officer responds` : 'autopilot off, waiting for officer';
    log(report.id, kind === 'inspect' ? 'propose-inspection' : kind === 'review' ? 'review' : kind === 'plan' ? 'plan' : 'propose-team', `${plan.summary} — ${wait}. ${reason}`, { mode: 'needs-approval', status, approval_id: ap.id });
    broadcast('approval:new', view(ap));
    refinePlan(ap, report, reason);
    return ap;
  }

  function refinePlan(ap, report, reason) {
    if (ap.kind === 'review' || ap.kind === 'inspect') return;
    Promise.resolve(writePlan({ report, reason, steps: ap.plan.steps })).then(text => {
      if (!text) return;
      const cur = db.approval(ap.id);
      if (!cur) return;
      const next = db.updateApproval(ap.id, { plan: { ...cur.plan, text, by: 'gemini' } });
      broadcast('approval:updated', view(next));
    }).catch(() => {});
  }

  function view(ap) {
    if (!ap) return null;
    if (isCell(ap.report_id)) return { ...ap, cell: ap.plan.cell, report: null };
    const r = db.get(ap.report_id);
    return { ...ap, report: r && { id: r.id, locality: r.locality, landmark: r.landmark, urgency: r.urgency, hazards: r.hazards, people_at_risk: r.people_at_risk, reporters: r.reporters, status: r.status, team: r.team } };
  }

  function teamPlan(report, kind) {
    const team = teams.nearest(db.teams(), report);
    const where = report.locality || 'the reported spot';
    const steps = [];
    if (team) steps.push(`Send ${team.name} from ${team.base} (${teams.km(team.distance)})`);
    else steps.push('No field team is free — send the next team that frees up');
    if (kind === 'plan') {
      steps.push(`Warn residents in ${where}`);
      steps.push(`Put up a barricade around ${report.landmark || where}`);
    }
    return { team_id: team ? team.id : null, team: team ? team.name : null, steps, summary: steps[0], text: steps.join(' · '), by: 'template' };
  }

  function handle(report, ctx = {}) {
    const f = facts(report, ctx);
    const d = policy.decide(f);
    const lang = ctx.lang || report.language;
    const said = [];
    if (ctx.satellite) d.reason = `${d.reason} · ${ctx.satellite}`;
    log(report.id, 'triage', d.reason);
    if (ctx.boost) log(report.id, 'satellite', `Satellite evidence added +${ctx.boost} urgency points (weights: ${ctx.weights}; only layers relevant to the reported hazards count)`);

    if (ctx.merged) {
      log(report.id, 'merge', `Merged a new report into ${report.id}: ${report.reporters} people have now reported it, urgency ${report.urgency}`);
      said.push(checkin.say(report.reporters === 2 ? 'merge1' : 'merge', lang, { others: report.reporters - 1 }));
    }

    const open = db.approvals({ open: true, reportId: report.id });
    if (d.tier === 'review') {
      if (!open.some(a => a.kind === 'review')) {
        propose(report, 'review', { steps: ['Read or listen to the report', 'Correct the hazards, approve, or dismiss'], summary: 'Not sure what this report means' }, d.reason);
      }
      said.push(checkin.say('review', lang));
    } else if (d.tier === 'high') {
      const plan = open.find(a => a.kind === 'plan');
      if (plan && ctx.worse && plan.status !== 'escalated') escalate(plan, 'resident says it is getting worse');
      else if (!plan && (!report.team_id || ctx.worse)) {
        for (const a of open.filter(x => x.kind === 'team')) close(a, 'rejected', 'agent', 'Replaced by a high-priority plan');
        if (ctx.worse) {
          const ap = propose(report, 'plan', teamPlan(report, 'plan'), d.reason, { status: 'escalated' });
          markEscalated(ap, 'resident says it is getting worse');
        } else propose(report, 'plan', teamPlan(report, 'plan'), d.reason, { due: later(escalateMin) });
      }
      said.push(checkin.say('high', lang));
    } else if (d.tier === 'medium') {
      if (!open.length && !report.team_id) {
        const plan = teamPlan(report, 'team');
        propose(report, 'team', plan, d.reason, { due: autopilot() ? later(autoApproveMin) : null });
        said.push(plan.team ? checkin.say('medium', lang, { team: plan.team }) : checkin.say('mediumNoTeam', lang));
      }
      warnArea(report, d.reason);
    } else if (d.tier === 'low') {
      log(report.id, 'acknowledge', 'Filed with no team needed yet; resident told when we will check back');
      scheduleCheckin(report, checkinMin);
      said.push(checkin.say('low', lang, { hours: Math.round(checkinMin / 60) }));
    }
    return { tier: d.tier, reason: d.reason, say: said.join(' ') };
  }

  function close(ap, status, by, note) {
    const next = db.updateApproval(ap.id, { status, decided_by: by, note: note || null, due_at: null });
    db.markActions('approval_id', ap.id, { status });
    broadcast('approval:updated', view(next));
    return next;
  }

  function markEscalated(ap, why) {
    db.update(ap.report_id, { escalated: true });
    log(ap.report_id, 'escalate', `Escalated to senior officer: ${why}`, { approval_id: ap.id });
    pushReport(ap.report_id);
  }

  function escalate(ap, why) {
    close(ap, 'escalated', 'agent', 'Escalated to senior officer');
    markEscalated(ap, why);
  }

  function assign(report, plan) {
    const chosen = plan.team_id && db.team(plan.team_id);
    const team = chosen && chosen.available ? chosen : teams.nearest(db.teams(), report);
    if (!team) {
      log(report.id, 'no-team', 'No field team is free; the ticket waits for the next free team');
      return null;
    }
    if (report.team_id && report.team_id !== team.id) db.setTeam(report.team_id, null);
    db.setTeam(team.id, report.id);
    db.update(report.id, { team_id: team.id, status: 'Team sent' });
    log(report.id, 'assign-team', `${team.name} assigned from ${team.base}; marked busy until the ticket is resolved`);
    scheduleCheckin(db.get(report.id), TEAM_CHECKIN_MIN);
    return team;
  }

  function decide(id, { decision, note, by = 'officer', teamId } = {}) {
    const ap = db.approval(Number(id));
    if (!ap) throw Object.assign(new Error('approval not found'), { status: 404 });
    if (!OPEN.includes(ap.status)) throw Object.assign(new Error(`already ${ap.status}`), { status: 409 });
    if (!['approve', 'reject', 'edit'].includes(decision)) throw Object.assign(new Error('decision must be approve, edit or reject'), { status: 400 });
    if (ap.kind === 'inspect') return decideInspection(ap, decision, by, note, teamId);
    const report = db.get(ap.report_id);
    if (decision === 'reject') {
      const done = close(ap, 'rejected', by, note);
      log(report.id, 'rejected', `Officer rejected: ${ap.plan.summary}${note ? ` — "${note}"` : ''}`, { approval_id: ap.id });
      return view(done);
    }
    const plan = { ...ap.plan };
    if (decision === 'edit') {
      if (teamId) {
        const t = db.team(teamId);
        if (t) Object.assign(plan, { team_id: t.id, team: t.name, summary: `Send ${t.name} from ${t.base}` });
      }
      if (note) plan.note = note;
      db.updateApproval(ap.id, { plan });
    }
    const status = by === 'agent' ? 'auto-approved' : 'approved';
    const done = close({ ...ap, plan }, status, by, note);
    const verb = by === 'agent' ? `Auto-approved after ${autoApproveMin} min with no officer response` : decision === 'edit' ? 'Officer edited and approved' : 'Officer approved';
    log(report.id, status, `${verb}: ${plan.summary}`, { approval_id: ap.id });
    if (ap.kind === 'review') {
      if (report.hazards.length) {
        const r = db.update(report.id, { confidence: 1 });
        handle(r, { reviewed: true });
      }
    } else {
      assign(report, plan);
      if (ap.kind === 'plan') {
        warnArea(db.get(report.id), 'officer approved the safety plan');
        log(report.id, 'barricade', `Barricade suggested around ${report.landmark || report.locality || 'the spot'}`);
      }
    }
    pushReport(report.id);
    return view(db.approval(ap.id));
  }

  function decideInspection(ap, decision, by, note, teamId) {
    if (decision === 'reject') {
      close(ap, 'rejected', by, note);
      log(ap.report_id, 'rejected', `Officer rejected: ${ap.plan.summary}${note ? ` — "${note}"` : ''}`, { approval_id: ap.id });
      return view(db.approval(ap.id));
    }
    const plan = { ...ap.plan };
    const t = teamId && db.team(teamId);
    if (t) Object.assign(plan, { team_id: t.id, team: t.name });
    if (note) plan.note = note;
    db.updateApproval(ap.id, { plan });
    close({ ...ap, plan }, 'approved', by, note);
    log(ap.report_id, 'inspect', `Officer approved a pre-emptive inspection of ${plan.cell}${plan.near ? ` near ${plan.near}` : ''}${plan.team ? ` by ${plan.team}` : ''}. No ticket is opened and the team is not marked busy`, { approval_id: ap.id });
    return view(db.approval(ap.id));
  }

  function inspect(result, busyCells = new Set()) {
    if (!result || !result.top) return [];
    const open = db.approvals({ open: true }).filter(a => a.kind === 'inspect');
    const made = [];
    for (const c of result.top) {
      if (open.length + made.length >= INSPECT_MAX_OPEN) break;
      if (c.score < INSPECT_MIN_SCORE || !c.satellite || busyCells.has(c.id)) continue;
      const key = `CELL:${c.id}`;
      const recent = db.approvals({ reportId: key }).some(a => OPEN.includes(a.status) || now() - Date.parse(a.created_at) < (INSPECT_COOLDOWN_MIN * MIN) / scale);
      if (recent) continue;
      const near = geo.nearestLocality(c.lat, c.lng);
      const team = teams.nearest(db.teams(), c);
      const steps = [
        team ? `Send ${team.name} from ${team.base} (${teams.km(team.distance)}) for a ground check` : 'No field team is free — inspect when one frees up',
        'Look for cracks, sinking, smoke or hot ground and report back',
        'Open a ticket only if something is found'
      ];
      const plan = { cell: c.id, lat: c.lat, lng: c.lng, near: near ? near.name : null, score: c.score, breakdown: c.breakdown, team_id: team ? team.id : null, team: team ? team.name : null, steps, summary: `Pre-emptive inspection of ${c.id}${near ? ` near ${near.name}` : ''}`, text: steps.join(' · '), by: 'template' };
      const reason = `${result.label}: ${c.score.toFixed(2)} (${c.breakdown}). ${result.advice}. No field team is on an open ticket in this cell`;
      made.push(propose({ id: key }, 'inspect', plan, reason));
    }
    return made;
  }

  function tick() {
    const t = iso();
    for (const ap of db.dueApprovals(t)) {
      if (ap.kind === 'plan') escalate(ap, `not handled within ${escalateMin} min`);
      else if (ap.kind === 'team' && autopilot()) decide(ap.id, { decision: 'approve', by: 'agent' });
      else db.updateApproval(ap.id, { due_at: null });
    }
    for (const c of db.dueCheckins(t)) {
      const report = db.get(c.report_id);
      if (!report || (c.kind === 'progress' && report.status === 'Resolved')) { db.updateCheckin(c.id, { status: 'cancelled' }); continue; }
      openCheckin(report, c);
    }
  }

  function openCheckin(report, c) {
    db.updateCheckin(c.id, { status: 'due' });
    const q = Object.fromEntries(['hi', 'en', 'bn'].map(l => [l, checkin.question(c, report, l)]));
    const asked = c.kind === 'closing' ? 'Kya ab theek hai?' : `${q.hi.replace(/^Ticket [^:]+: /, '').split('?')[0]}?`;
    log(report.id, 'checkin-due', `Asked the resident: "${asked}"`);
    broadcast('checkin:due', { id: report.id, checkin: c.id, kind: c.kind, question: q }, { ticket: report.id });
  }

  function askNow(reportId) {
    const report = db.get(reportId);
    if (!report) return null;
    db.cancelCheckins(reportId);
    const c = db.addCheckin({ report_id: reportId, kind: report.status === 'Resolved' ? 'closing' : 'progress', due_at: iso(), status: 'scheduled', created_at: iso() });
    openCheckin(report, c);
    return db.checkin(c.id);
  }

  function currentCheckin(reportId, lang) {
    const report = db.get(reportId);
    const c = report && db.openCheckin(reportId);
    if (!c) return null;
    return { id: c.id, kind: c.kind, due_at: c.due_at, question: checkin.question(c, report, lang) };
  }

  function release(report, why) {
    if (!report.team_id) return;
    const t = db.setTeam(report.team_id, null);
    log(report.id, 'release-team', `${t ? t.name : report.team_id} is free again: ${why}`);
  }

  function finish(report, by, why) {
    release(report, why);
    db.cancelCheckins(report.id);
    for (const a of db.approvals({ open: true, reportId: report.id })) close(a, 'approved', by, 'Ticket resolved');
  }

  function statusChanged(before, after) {
    if (before.status === after.status) return;
    if (after.status === 'Resolved') {
      finish(after, 'officer', 'ticket resolved');
      log(after.id, 'close', 'Resolved by officer; asking the resident to confirm it is fixed');
      const c = db.addCheckin({ report_id: after.id, kind: 'closing', due_at: iso(), created_at: iso() });
      openCheckin(db.get(after.id), c);
    } else if (after.status === 'Team sent') {
      for (const a of db.approvals({ open: true, reportId: after.id })) close(a, 'approved', 'officer', 'Officer updated the ticket directly');
    }
  }

  function answer(reportId, { text, answer: given, lang } = {}) {
    const c = db.openCheckin(reportId);
    const report = db.get(reportId);
    if (!c || !report) return null;
    const heard = String(given || text || '').slice(0, 300);
    const outcome = checkin.parseAnswer(heard, c.kind);
    if (outcome === 'unclear') return { outcome, say: checkin.reply('unclear', lang), report };
    db.updateCheckin(c.id, { status: 'answered', answer: heard, outcome });
    log(report.id, 'checkin-answer', `Resident answered "${heard}" → ${outcome}`);

    if (c.kind === 'closing') {
      if (outcome === 'fixed') log(report.id, 'close', 'Resident confirmed the problem is fixed');
      else {
        db.update(report.id, { status: 'New', team_id: null, escalated: false });
        log(report.id, 'reopen', 'Resident says it is not fixed; ticket reopened');
        handle(db.get(report.id), { reopened: true, lang });
      }
    } else if (outcome === 'worse') {
      const points = (report.points || 0) + 3;
      const lvl = urgency.WEIGHT[urgency.level(points)] > urgency.WEIGHT[BUMP[report.urgency]] ? urgency.level(points) : BUMP[report.urgency];
      const r = db.update(report.id, { points, urgency: lvl });
      log(report.id, 'rescore', `Re-scored after resident said it is worse: ${report.urgency} → ${lvl}`);
      handle(r, { worse: true, lang });
      scheduleCheckin(db.get(report.id), TEAM_CHECKIN_MIN);
    } else if (outcome === 'same') {
      scheduleCheckin(report, report.team_id ? TEAM_CHECKIN_MIN : checkinMin);
    } else if (outcome === 'fixed') {
      finish(report, 'resident', 'resident says it is fixed');
      db.update(report.id, { status: 'Resolved' });
      log(report.id, 'close', 'Resident says it is fixed; ticket closed');
    }
    return { outcome, say: checkin.reply(outcome, lang), report: pushReport(report.id) };
  }

  function corrected(before, after) {
    db.markActions('report_id', after.id, { corrected: 1 });
    const fmt = list => list.map(h => policy.LABEL[h] || h).join(' + ') || 'nothing';
    log(after.id, 'corrected', `Officer corrected hazards: ${fmt(before.hazards)} → ${fmt(after.hazards)}. Earlier agent decisions on this ticket are marked as corrected`);
    for (const a of db.approvals({ open: true, reportId: after.id }).filter(x => x.kind === 'review')) close(a, 'approved', 'officer', 'Hazards corrected by officer');
    if (after.status !== 'Resolved') handle(after, { corrected: true });
  }

  function setAutopilot(on) {
    db.setSetting('autopilot', !!on);
    for (const a of db.approvals({ open: true }).filter(x => x.kind === 'team' && x.status === 'pending')) {
      const next = db.updateApproval(a.id, { due_at: on ? later(autoApproveMin) : null });
      broadcast('approval:updated', view(next));
    }
    log(null, 'autopilot', on ? 'Autopilot on: medium-risk proposals auto-approve if no officer responds' : 'Autopilot off: every proposal waits for the officer');
    broadcast('autopilot', { on: !!on });
    return !!on;
  }

  return {
    handle, decide, tick, inspect, answer, askNow, currentCheckin, statusChanged, corrected, setAutopilot, warnArea, view,
    autopilot, reset: () => warned.clear(),
    config: { scale, autoApproveMin, escalateMin, checkinMin, teamCheckinMin: TEAM_CHECKIN_MIN }
  };
}

module.exports = { createAgent };
