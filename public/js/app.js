(() => {
  const $ = id => document.getElementById(id);
  const api = async (url, body) => {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
    return data;
  };

  const T = {
    hi: {
      title: 'Khatra dikha? Bolkar batayein.', subtitle: 'Dhuan, aag, daraar, zameen dhansna, garam zameen ya gas.',
      tapToSpeak: 'Dabaayein aur boliye', listening: 'Sun rahe hain… boliye', thinking: 'Samajh rahe hain…', tapToStop: 'Rokne ke liye dabaayein',
      transcriptEmpty: 'Aapki baat yahan dikhegi…', typeInstead: 'Bol nahi sakte? Yahan likhein (Wispr Flow se bhi bol sakte hain)', send: 'Aage badhein',
      samplesTitle: 'Sample report try karein (bina mic ke)', mine: 'Aapki reports', confirmTitle: 'Kya yeh sahi hai?', pickPlace: 'Jagah chunein',
      yes: 'Haan, sahi hai', no: 'Dobara bolein', newReport: 'Nayi report', statusTitle: 'Apni report ka haal jaanein', statusSub: 'Boliye: "JB 42 ka kya hua?"',
      check: 'Dekhein', navStatus: 'Status', otherLang: 'Koi aur', hazard: 'Khatra', place: 'Jagah', near: 'Paas mein', urgency: 'Zaroorat',
      sayYesNo: 'Boliye "haan" ya "nahi" — ya button dabaayein', registered: 'Report darj ho gayi', savedPhone: 'Phone par save ho gayi',
      savedPhoneSub: 'Network aate hi apne aap bhej denge.', listen: '🔊 Sunein', ticketStatus: 'Haal', officerNote: 'Officer ka sandesh',
      needPlace: 'Pehle jagah chunein', reporters: 'logon ne bataya', noMic: 'Is browser mein mic nahi chalega. Chrome use karein, ya likhein / sample try karein.',
      offline: 'Network nahi hai. Report phone par save hogi aur baad mein apne aap jayegi.', pending: 'report bhejni baaki',
      greet: 'Hindi ke liye yeh button dabaayein', listeningYesNo: 'Sun rahe hain — haan ya nahi boliye', speechOffline: 'Bina network ke browser sun nahi pata. Neeche likh dijiye — report phone par save ho jayegi.', offlineRaw: 'Network nahi hai. Aapki baat phone par save hogi, aur network aate hi samajh kar team ko bhej denge.', tapMicToAnswer: 'Mic dabaakar haan ya nahi boliye', merged: 'Is jagah se pehle bhi report aayi thi — aapki report usi ticket mein jod di gayi, ab yeh aur zaroori hai.',
      checkinTitle: '🤖 Aapse ek sawaal', worse: '📈 Badh raha hai', same: '➖ Waisa hi hai', fixed: '✅ Theek ho gaya', closeYes: '✅ Haan, theek hai', closeNo: '❌ Nahi, theek nahi',
      team: 'Team', escalatedTxt: 'Senior officer ko bataya gaya', areaWarn: '⚠️ Aapke ilaake ke liye chetavani', answerByVoice: 'Mic dabaakar jawaab boliye — ya button dabaayein',
      how1: 'Boliye', how1s: 'Apni bhasha mein', how2: 'Check karein', how2s: 'Hum padhkar sunaayenge', how3: 'Ticket', how3s: 'JB number milega',
      how4: 'Madad aayegi', how4s: 'Hum haal poochhenge', howMore: 'Poora tareeka dekhein →', navHow: 'Kaise kaam karta hai',
      typedPh: 'Jaise: Bokapahari mein school ke peeche daraar se dhuan nikal raha hai'
    },
    en: {
      title: 'Seen a hazard? Just say it.', subtitle: 'Smoke, fire, cracks, sinking ground, hot ground or gas.',
      tapToSpeak: 'Tap and speak', listening: 'Listening… go ahead', thinking: 'Understanding…', tapToStop: 'Tap to stop',
      transcriptEmpty: 'What you say will appear here…', typeInstead: 'Can\'t speak? Type here (or dictate with Wispr Flow)', send: 'Continue',
      samplesTitle: 'Try a sample report (no mic needed)', mine: 'Your reports', confirmTitle: 'Is this right?', pickPlace: 'Choose the place',
      yes: 'Yes, correct', no: 'Say it again', newReport: 'New report', statusTitle: 'Check your report', statusSub: 'Say: "What happened to JB 42?"',
      check: 'Check', navStatus: 'Status', otherLang: 'Other', hazard: 'Hazard', place: 'Place', near: 'Near', urgency: 'Urgency',
      sayYesNo: 'Say "yes" or "no" — or tap a button', registered: 'Report registered', savedPhone: 'Saved on this phone',
      savedPhoneSub: 'It will be sent automatically when the network is back.', listen: '🔊 Listen', ticketStatus: 'Status', officerNote: 'Officer note',
      needPlace: 'Choose a place first', reporters: 'people reported', noMic: 'This browser cannot listen. Use Chrome, or type / try a sample.',
      offline: 'No network. Reports will be saved on this phone and sent later.', pending: 'report waiting to send',
      greet: 'Tap here for English', listeningYesNo: 'Listening — say yes or no', speechOffline: 'Browser speech needs internet. Type below instead — the report will be saved on this phone.', offlineRaw: 'No network. Your words are saved on this phone and will be understood and sent to the team when the network is back.', tapMicToAnswer: 'Tap the mic and say yes or no', merged: 'Someone reported this spot already — your report was added to that ticket, which raises its priority.',
      checkinTitle: '🤖 A quick question', worse: '📈 Getting worse', same: '➖ Same as before', fixed: '✅ Fixed', closeYes: '✅ Yes, it is fine', closeNo: '❌ No, not fixed',
      team: 'Team', escalatedTxt: 'Escalated to a senior officer', areaWarn: '⚠️ Warning for your area', answerByVoice: 'Tap the mic and answer — or tap a button',
      how1: 'Speak', how1s: 'In your language', how2: 'Check', how2s: 'We read it back', how3: 'Ticket', how3s: 'You get a JB number',
      how4: 'Help comes', how4s: 'We follow up', howMore: 'See how it works →', navHow: 'How it works',
      typedPh: 'E.g. Smoke is coming out of a crack behind the school in Bokapahari'
    },
    bn: {
      title: 'Bipod dekhechhen? Bole din.', subtitle: 'Dhonya, agun, phatol, mati dhosa, gorom mati ba gas.',
      tapToSpeak: 'Chepe bolun', listening: 'Shunchhi… bolun', thinking: 'Bujhchhi…', tapToStop: 'Thamate chapun',
      transcriptEmpty: 'Apnar kotha ekhane dekhabe…', typeInstead: 'Bolte parchhen na? Ekhane likhun', send: 'Egiye jan',
      samplesTitle: 'Sample report try korun (mic chhara)', mine: 'Apnar report', confirmTitle: 'Eta ki thik?', pickPlace: 'Jayga bechhe nin',
      yes: 'Hyan, thik', no: 'Abar bolun', newReport: 'Notun report', statusTitle: 'Apnar report-er khobor', statusSub: 'Bolun: "JB 42 er ki holo?"',
      check: 'Dekhun', navStatus: 'Status', otherLang: 'Onno', hazard: 'Bipod', place: 'Jayga', near: 'Kachhe', urgency: 'Joruri',
      sayYesNo: '"Hyan" ba "na" bolun — ba button chapun', registered: 'Report jama hoyechhe', savedPhone: 'Phone-e save holo',
      savedPhoneSub: 'Network ele nijei pathano hobe.', listen: '🔊 Shunun', ticketStatus: 'Obostha', officerNote: 'Officer-er note',
      needPlace: 'Age jayga bechhe nin', reporters: 'jon janiyechhen', noMic: 'Ei browser-e mic cholbe na. Chrome use korun.',
      offline: 'Network nei. Report phone-e save hobe.', pending: 'report pathano baki',
      greet: 'Banglar jonno ei button chapun', listeningYesNo: 'Shunchhi — hyan ba na bolun', speechOffline: 'Network chhara browser shunte pare na. Niche likhun.', offlineRaw: 'Network nei. Apnar kotha phone-e save holo, network ele bujhe team-ke pathano hobe.', tapMicToAnswer: 'Mic chepe hyan ba na bolun', merged: 'Ei jayga theke aage-o report esechhe — apnar report sei ticket-e jog kora holo.',
      checkinTitle: '🤖 Ekti proshno', worse: '📈 Barchhe', same: '➖ Ek-i rokom', fixed: '✅ Thik hoye gechhe', closeYes: '✅ Hyan, thik achhe', closeNo: '❌ Na, thik hoyni',
      team: 'Team', escalatedTxt: 'Senior officer-ke janano hoyechhe', areaWarn: '⚠️ Apnar elakar jonno sotorkota', answerByVoice: 'Mic chepe uttor bolun — ba button chapun',
      how1: 'Bolun', how1s: 'Nijer bhashay', how2: 'Mile dekhun', how2s: 'Amra pore shonabo', how3: 'Ticket', how3s: 'JB number paben',
      how4: 'Sahajyo ashbe', how4s: 'Amra khobor nebo', howMore: 'Kibhabe kaj kore dekhun →', navHow: 'Kibhabe kaj kore',
      typedPh: 'Jemon: Bokapaharite schooler pichhone fatol theke dhoa berochhe'
    }
  };

  const HZ = {
    hi: { smoke: '💨 Dhuan', fire: '🔥 Aag', crack: '⚡ Daraar', subsidence: '🕳️ Zameen dhansna', heat: '🌡️ Garam zameen', gas: '☁️ Gas / badbu' },
    en: { smoke: '💨 Smoke', fire: '🔥 Fire', crack: '⚡ Cracks', subsidence: '🕳️ Ground sinking', heat: '🌡️ Hot ground', gas: '☁️ Gas / smell' },
    bn: { smoke: '💨 Dhonya', fire: '🔥 Agun', crack: '⚡ Phatol', subsidence: '🕳️ Mati dhosa', heat: '🌡️ Gorom mati', gas: '☁️ Gas / gondho' }
  };
  const PEOPLE = {
    hi: { children: 'Bachche', school: 'School', homes: 'Ghar', people: 'Log', elderly: 'Buzurg', 'public place': 'Public jagah' },
    en: { children: 'Children', school: 'School', homes: 'Homes', people: 'People', elderly: 'Elderly', 'public place': 'Public place' },
    bn: { children: 'Bachcha', school: 'School', homes: 'Bari', people: 'Lok', elderly: 'Boyosko', 'public place': 'Public jayga' }
  };
  const STATUS_TXT = {
    hi: { New: 'Nayi', 'Team sent': 'Team bheji gayi', Resolved: 'Hal ho gaya' },
    en: { New: 'New', 'Team sent': 'Team sent', Resolved: 'Resolved' },
    bn: { New: 'Notun', 'Team sent': 'Team pathano hoyechhe', Resolved: 'Somadhan' }
  };

  const SAMPLES = [
    { tag: 'Hinglish', lang: 'hi', text: 'Pathardih mein school ke peeche zameen mein daraar aa gayi hai, dhuan nikal raha hai, bachche wahan khelte hain' },
    { tag: 'Same spot again → merges', lang: 'hi', text: 'Bokapahari school ke paas daraar se dhuan aa raha hai, abhi aur badh gaya hai' },
    { tag: 'हिंदी', lang: 'hi', text: 'लोदना में घर के सामने ज़मीन धंस गई है, बहुत खतरा है, तुरंत आइए' },
    { tag: 'বাংলা', lang: 'bn', text: 'Jealgora তে মাটিতে ফাটল, ধোঁয়া বের হচ্ছে, বাড়ির পাশে' },
    { tag: 'Unclear → follow-up', lang: 'hi', text: 'Yahan ghar ke paas kuch ajeeb ho raha hai, jaldi aaiye' },
    { tag: 'English', lang: 'en', text: 'The ground near the temple in Kujama is very hot and there is a gas smell' }
  ];

  const state = { lang: localStorage.getItem('jb-lang') || 'hi', health: null, parse: null, previous: null, tries: 0, busy: false, coords: null, localities: [], es: null, watching: null };
  const t = k => (T[state.lang] || T.hi)[k] || T.hi[k] || k;
  const L = () => (state.lang === 'other' ? 'hi' : state.lang);

  function toast(msg, ms = 3500) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  function applyLang() {
    document.querySelectorAll('.lang').forEach(b => b.classList.toggle('active', b.dataset.lang === state.lang));
    const dict = T[L()];
    document.querySelectorAll('[data-i18n]').forEach(el => { const v = dict[el.dataset.i18n]; if (v) el.textContent = v; });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { const v = dict[el.dataset.i18nPh]; if (v) el.placeholder = v; });
    document.documentElement.lang = L();
    renderSamples();
    renderMine();
  }

  function renderSamples() {
    $('samples').innerHTML = '';
    for (const s of SAMPLES) {
      const b = document.createElement('button');
      b.className = 'sample';
      b.innerHTML = `<b></b><span></span>`;
      b.querySelector('b').textContent = s.tag;
      b.querySelector('span').textContent = s.text;
      b.onclick = () => {
        if (state.lang === 'other' || (s.lang !== state.lang && s.lang !== 'hi')) setLang(s.lang);
        state.previous = null; state.tries = 0;
        showTranscript(s.text);
        handleText(s.text);
      };
      $('samples').appendChild(b);
    }
  }

  function renderMine() {
    const mine = ReportQueue.mine();
    $('mineWrap').classList.toggle('hidden', !mine.length);
    $('mine').innerHTML = '';
    for (const m of mine) {
      const a = document.createElement('a');
      a.href = `#/ticket/${m.id}`;
      a.innerHTML = '<b></b><span class="muted"></span>';
      a.querySelector('b').textContent = m.id;
      a.querySelector('span').textContent = [(m.hazards || []).map(h => HZ[L()][h]).join(', '), m.locality].filter(Boolean).join(' · ');
      $('mine').appendChild(a);
    }
  }

  function setLang(lang) {
    state.lang = lang;
    localStorage.setItem('jb-lang', lang);
    applyLang();
    if (lang === 'other') location.hash = '#/voice-note';
    else if (location.hash.startsWith('#/voice-note')) location.hash = '#/';
  }

  function showTranscript(finalText, interim = '') {
    const el = $('transcript');
    el.classList.toggle('empty', !finalText && !interim);
    if (!finalText && !interim) { el.textContent = t('transcriptEmpty'); return; }
    el.textContent = finalText;
    if (interim) { const s = document.createElement('span'); s.className = 'interim'; s.textContent = ' ' + interim; el.appendChild(s); }
  }

  function micState(mode) {
    const btn = $('micBtn');
    btn.classList.toggle('listening', mode === 'listening');
    btn.classList.toggle('busy', mode === 'busy');
    $('micLabel').textContent = mode === 'listening' ? t('listening') : mode === 'busy' ? t('thinking') : t('tapToSpeak');
    $('micHint').textContent = mode === 'listening' ? t('tapToStop') : '';
  }

  async function capture(lang, onInterim) {
    if (state.health && state.health.speech === 'wispr' && Voice.canRecord) {
      try {
        const blob = await Voice.recorder({ maxMs: 15000 });
        micState('busy');
        return await Voice.wisprTranscribe(blob, lang);
      } catch (e) {
        toast(`Wispr: ${e.message} — browser speech use kar rahe hain`);
      }
    }
    return Voice.listen({ lang, onInterim });
  }

  async function onMic() {
    if (Voice.speaking()) Voice.hush();
    if (state.busy) { Voice.stop(); return; }
    if (!Voice.canListen && !(state.health && state.health.speech === 'wispr')) { toast(t('noMic'), 5000); $('typeBox').open = true; return; }
    state.busy = true;
    micState('listening');
    if (!state.previous) showTranscript('');
    try {
      const text = await capture(L(), (f, i) => showTranscript(f, i));
      showTranscript(text);
      micState('busy');
      await handleText(text);
    } catch (e) {
      if (e.message === 'no-recognition') toast(t('noMic'), 5000);
      else if (e.message === 'network') { toast(t('speechOffline'), 6000); $('typeBox').open = true; }
      else if (e.message !== 'no-speech' && e.message !== 'aborted') toast(`Mic: ${e.message}`);
    } finally {
      state.busy = false;
      micState('idle');
    }
  }

  async function handleText(text) {
    if (!text || !text.trim()) return;
    micState('busy');
    let res;
    try {
      res = await api('/api/parse', { text, lang: L(), previous: state.previous, lat: state.coords && state.coords.lat, lng: state.coords && state.coords.lng });
    } catch (e) {
      micState('idle');
      if (e.status) return toast(`Error: ${e.message}`);
      state.parse = { transcript: (state.previous ? state.previous.transcript + ' — ' : '') + text, hazards: [], uncertain: [], peopleAtRisk: [], locality: null, landmark: null, urgency: 'Pending', urgencyWords: 0, missing: [], offlineRaw: true };
      state.previous = null; state.tries = 0;
      $('questionBox').classList.add('hidden');
      state.readBack = t('offlineRaw');
      location.hash = '#/confirm';
      return;
    }
    micState('idle');
    state.parse = res.parse;
    if (res.followUp && state.tries < 2) {
      state.tries++;
      state.previous = res.parse;
      $('questionBox').textContent = '🤔 ' + res.followUp.text;
      $('questionBox').classList.remove('hidden');
      await Voice.speak(res.followUp.text, L());
      if (Voice.canListen) onMic();
      else $('typeBox').open = true;
      return;
    }
    $('questionBox').classList.add('hidden');
    state.previous = null;
    state.tries = 0;
    state.readBack = res.readBack;
    location.hash = '#/confirm';
  }

  function renderConfirm() {
    const p = state.parse;
    if (!p) { location.hash = '#/'; return; }
    const lang = L();
    const hz = p.hazards.length
      ? p.hazards.map(h => `<span class="chip hz${p.uncertain.includes(h) ? ' unsure' : ''}">${HZ[lang][h]}${p.uncertain.includes(h) ? ' ?' : ''}</span>`).join('')
      : '<span class="muted">—</span>';
    const ppl = p.peopleAtRisk.map(x => `<span class="chip">${PEOPLE[lang][x] || x}</span>`).join('') || '<span class="muted">—</span>';
    const where = [p.locality, p.landmark].filter(Boolean).join(' · ');
    $('confirmBody').innerHTML = `
      <p class="transcript" style="font-size:15px;margin:0 0 14px"></p>
      <dl class="kv">
        <dt>${t('hazard')}</dt><dd><div class="chips">${hz}</div></dd>
        <dt>${t('place')}</dt><dd id="placeVal"></dd>
        <dt>${t('near')}</dt><dd><div class="chips">${ppl}</div></dd>
        <dt>${t('urgency')}</dt><dd><span class="urg ${p.urgency}">${p.urgency}</span></dd>
      </dl>`;
    $('confirmBody').querySelector('.transcript').textContent = `“${p.transcript}”`;
    $('placeVal').textContent = where || (state.coords ? '📍 GPS' : '—');
    if (p.offlineRaw) {
      const note = document.createElement('p');
      note.className = 'question';
      note.textContent = '📴 ' + t('offlineRaw');
      $('confirmBody').prepend(note);
    }
    const needPlace = !p.locality && !state.coords;
    $('placePicker').classList.toggle('hidden', !needPlace);
    $('confirmHint').textContent = t('sayYesNo');
    $('confirmMic').classList.toggle('hidden', !Voice.canListen);
    confirmByVoice();
  }

  async function confirmByVoice(skipSpeech) {
    if (!skipSpeech) {
      if (!state.readBack) return;
      const text = state.readBack;
      state.readBack = null;
      await Voice.speak(text, L());
    }
    if (!Voice.canListen || location.hash !== '#/confirm') return;
    const mic = $('confirmMic');
    try {
      mic.classList.add('listening');
      $('confirmHint').textContent = '🎙️ ' + t('listeningYesNo');
      const heard = await Voice.listen({ lang: L(), maxMs: 6000 });
      const { intent } = await api('/api/intent', { text: heard });
      if (location.hash !== '#/confirm') return;
      if (intent === 'yes') submitReport();
      else if (intent === 'no') retry();
      else $('confirmHint').textContent = `"${heard}" — ${t('sayYesNo')}`;
    } catch (e) {
      $('confirmHint').textContent = e.message === 'not-allowed' ? t('tapMicToAnswer') : t('sayYesNo');
    } finally {
      mic.classList.remove('listening');
    }
  }

  function retry() {
    Voice.stop();
    state.parse = null; state.previous = null; state.tries = 0;
    showTranscript('');
    location.hash = '#/';
  }

  async function submitReport() {
    Voice.stop();
    const p = state.parse;
    if (!p) return;
    let { locality, lat, lng } = p;
    if (!locality && !state.coords) {
      const pick = $('placeSelect').value;
      if (!pick && !p.offlineRaw) { toast(t('needPlace')); $('placeSelect').focus(); return; }
      const loc = state.localities.find(l => l.name === pick);
      if (loc) { locality = loc.name; lat = loc.lat; lng = loc.lng; }
    } else if (!locality && state.coords) ({ lat, lng } = state.coords);
    $('yesBtn').disabled = true;
    try {
      const out = await ReportQueue.submit({
        transcript: p.transcript, language: L(), hazards: p.hazards, locality, landmark: p.landmark,
        lat, lng, peopleAtRisk: p.peopleAtRisk, urgencyWords: p.urgencyWords, source: 'voice', needsParse: !!p.offlineRaw
      });
      state.parse = null;
      if (out.queued) {
        state.lastQueued = true;
        location.hash = '#/ticket/queued';
      } else {
        state.justCreated = { id: out.report.id, confirmation: out.confirmation, merged: out.merged, say: out.agent && out.agent.say };
        location.hash = `#/ticket/${out.report.id}`;
      }
    } catch (e) {
      toast(`Error: ${e.message}`);
    } finally {
      $('yesBtn').disabled = false;
    }
  }

  async function renderTicket(id) {
    const card = $('ticketCard');
    if (id === 'queued') {
      card.innerHTML = `<div class="big-check wait">⏳</div><h2>${t('savedPhone')}</h2><p class="muted">${t('savedPhoneSub')}</p><p class="muted">${ReportQueue.pending()} ${t('pending')}</p>`;
      Voice.speak(t('savedPhone') + '. ' + t('savedPhoneSub'), L());
      return;
    }
    let data;
    try { data = await api(`/api/reports/${encodeURIComponent(id)}?lang=${L()}`); }
    catch { card.innerHTML = `<h2>${id}</h2><p class="muted">Ticket not found</p>`; return; }
    const r = data.report;
    const lang = L();
    const fresh = state.justCreated && state.justCreated.id === r.id ? state.justCreated : null;
    card.innerHTML = `
      ${fresh ? `<div class="big-check">✓</div><h2>${t('registered')}</h2>${fresh.merged ? `<p class="muted">${t('merged')}</p>` : ''}<p class="agent-say hidden" id="tkSay"></p>` : ''}
      <div class="ticket-num"></div>
      <p><span class="status ${r.status === 'Team sent' ? '' : r.status}" data-s="${r.status}">${STATUS_TXT[lang][r.status]}</span>
         <span class="urg ${r.urgency}">${r.urgency}</span></p>
      <div class="chips" style="justify-content:center;margin:10px 0">${r.hazards.map(h => `<span class="chip hz">${HZ[lang][h]}</span>`).join('')}</div>
      <p class="muted" id="tkWhere"></p>
      ${r.reporters > 1 ? `<p class="muted">👥 ${r.reporters} ${t('reporters')}</p>` : ''}
      <p class="muted" id="tkTeam"></p>
      <p class="sat-say hidden" id="tkSatSay"></p>
      ${r.escalated && r.status !== 'Resolved' ? `<p class="esc-tag">⬆️ ${t('escalatedTxt')}</p>` : ''}
      <div id="tkNote"></div>
      <button class="btn primary" id="listenBtn" style="margin-top:10px">${t('listen')}</button>`;
    card.querySelector('.ticket-num').textContent = r.id;
    $('tkWhere').textContent = [r.locality, r.landmark].filter(Boolean).join(' · ');
    $('tkTeam').textContent = r.team && r.status !== 'Resolved' ? `🚒 ${t('team')}: ${r.team.name} (${r.team.base})` : '';
    const satLine = data.satellite && data.satellite[lang];
    if (satLine) { $('tkSatSay').textContent = '🛰️ ' + satLine; $('tkSatSay').classList.remove('hidden'); }
    const satSpoken = data.satellite && data.satellite.available ? satLine : '';
    if (fresh && fresh.say) { $('tkSay').textContent = '🤖 ' + fresh.say; $('tkSay').classList.remove('hidden'); }
    if (r.officer_note) {
      const n = document.createElement('div');
      n.className = 'question';
      n.style.textAlign = 'left';
      n.textContent = `${t('officerNote')}: ${r.officer_note}`;
      $('tkNote').appendChild(n);
    }
    $('listenBtn').onclick = () => Voice.speak([data.statusLine, satLine].filter(Boolean).join(' '), lang);
    watch(r.id);
    renderMine();
    if (fresh) {
      state.justCreated = null;
      await Voice.speak([fresh.confirmation, fresh.say, satSpoken].filter(Boolean).join(' '), lang);
    }
    if (location.hash === `#/ticket/${r.id}`) loadCheckin(r.id);
  }

  const onTicket = id => location.hash === `#/ticket/${id}`;

  async function loadCheckin(id) {
    let c = null;
    try { c = (await api(`/api/reports/${encodeURIComponent(id)}/checkin?lang=${L()}`)).checkin; } catch {}
    if (!onTicket(id)) return;
    if (!c) { $('checkinBox').classList.add('hidden'); return; }
    showCheckin(id, c);
  }

  function showCheckin(id, c) {
    const box = $('checkinBox');
    const opts = c.kind === 'closing' ? [['fixed', t('closeYes')], ['notfixed', t('closeNo')]] : [['worse', t('worse')], ['same', t('same')], ['fixed', t('fixed')]];
    box.innerHTML = `<h3>${t('checkinTitle')}</h3><p class="checkin-q"></p>
      <div class="center"><button class="mic small-mic" id="checkinMic" aria-label="Answer by voice">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/></svg>
      </button></div>
      <div class="row checkin-opts">${opts.map(([v, label]) => `<button class="btn ghost" data-answer="${v}">${label}</button>`).join('')}</div>
      <p class="muted center" id="checkinHint">${t('answerByVoice')}</p>`;
    box.querySelector('.checkin-q').textContent = c.question;
    box.classList.remove('hidden');
    box.querySelectorAll('[data-answer]').forEach(b => b.onclick = () => { Voice.stop(); answerCheckin(id, { answer: b.dataset.answer }); });
    $('checkinMic').onclick = () => { Voice.hush(); Voice.stop(); setTimeout(() => listenCheckin(id), 150); };
    if (state.spokenCheckin === c.id) return;
    state.spokenCheckin = c.id;
    Voice.speak(c.question, L()).then(() => { if (onTicket(id) && Voice.canListen) listenCheckin(id); });
  }

  async function listenCheckin(id) {
    const mic = $('checkinMic');
    if (!mic || !Voice.canListen) return;
    try {
      mic.classList.add('listening');
      $('checkinHint').textContent = '🎙️ ' + t('listening');
      const heard = await Voice.listen({ lang: L(), maxMs: 7000 });
      if (onTicket(id)) await answerCheckin(id, { text: heard });
    } catch (e) {
      if ($('checkinHint')) $('checkinHint').textContent = t('answerByVoice');
    } finally {
      if ($('checkinMic')) $('checkinMic').classList.remove('listening');
    }
  }

  async function answerCheckin(id, body) {
    try {
      const out = await api(`/api/reports/${encodeURIComponent(id)}/checkin`, { ...body, lang: L() });
      if (out.outcome === 'unclear') {
        $('checkinHint').textContent = `${body.text ? `"${body.text}" — ` : ''}${out.say}`;
        Voice.speak(out.say, L());
        return;
      }
      $('checkinBox').classList.add('hidden');
      toast('🤖 ' + out.say, 5000);
      await Voice.speak(out.say, L());
      if (onTicket(id)) renderTicket(id);
    } catch (e) {
      toast(`Error: ${e.message}`);
    }
  }

  function showWarning(w) {
    const text = w.text[L()] || w.text.hi;
    const el = $('areaWarn');
    el.innerHTML = `<b></b><span></span>`;
    el.querySelector('b').textContent = t('areaWarn');
    el.querySelector('span').textContent = text;
    el.classList.remove('hidden');
    if (!location.hash.startsWith('#/ticket/')) toast('⚠️ ' + text, 7000);
    Voice.speak(text, L());
  }

  function ticketIds() {
    return [...new Set([state.watching, ...ReportQueue.mine().map(m => m.id)].filter(Boolean))].slice(0, 20);
  }

  function stream() {
    const ids = ticketIds();
    const key = ids.join(',');
    if (state.es && state.esKey === key) return state.es;
    if (state.es) state.es.close();
    state.esKey = key;
    state.es = new EventSource(`/api/stream?tickets=${encodeURIComponent(key)}`);
    state.es.addEventListener('report:updated', e => {
      const r = JSON.parse(e.data);
      if (state.watching === r.id && onTicket(r.id)) {
        renderTicket(r.id).then(async () => {
          const d = await api(`/api/reports/${r.id}?lang=${L()}`);
          toast('🔔 ' + d.statusLine, 5000);
          Voice.speak(d.statusLine, L());
        });
      }
    });
    state.es.addEventListener('checkin:due', e => {
      const c = JSON.parse(e.data);
      if (onTicket(c.id)) loadCheckin(c.id);
      else toast(`🤖 ${c.id}: ${c.question[L()] || c.question.hi}`, 7000);
    });
    state.es.addEventListener('area:warning', e => showWarning(JSON.parse(e.data)));
    return state.es;
  }
  function watch(id) { state.watching = id; stream(); }

  async function onStatusMic() {
    if (!Voice.canListen) { toast(t('noMic')); return; }
    const btn = $('statusMic');
    btn.classList.add('listening');
    try {
      const text = await Voice.listen({ lang: L(), onInterim: (f, i) => { $('statusTranscript').textContent = f + i; } });
      $('statusTranscript').textContent = text;
      await lookup(text);
    } catch (e) {
      if (e.message !== 'no-speech') toast(`Mic: ${e.message}`);
    } finally { btn.classList.remove('listening'); }
  }

  async function lookup(text) {
    const { intent, ticket } = await api('/api/intent', { text: /^\s*\d+\s*$/.test(text) ? `JB ${text}` : text });
    const id = intent === 'status' ? ticket : (/jb-?\d+/i.exec(text) || [])[0];
    if (!id) { toast('Ticket number samajh nahi aaya'); return; }
    const norm = id.toUpperCase().replace(/^JB-?(\d+)$/, (_, n) => `JB-${n.padStart(4, '0')}`);
    try {
      const d = await api(`/api/reports/${norm}?lang=${L()}`);
      location.hash = `#/ticket/${norm}`;
      Voice.speak(d.statusLine, L());
    } catch { const msg = `${norm} nahi mila`; toast(msg); Voice.speak(msg, L()); }
  }

  let noteMap, noteMarker, noteAudio;
  function initVoiceNote() {
    if (!noteMap) {
      noteMap = L_map('noteMap');
      noteMap.on('click', e => {
        state.notePos = e.latlng;
        if (noteMarker) noteMarker.setLatLng(e.latlng); else noteMarker = window.L.marker(e.latlng).addTo(noteMap);
        $('noteSend').disabled = !noteAudio;
      });
    }
    setTimeout(() => noteMap.invalidateSize(), 50);
  }

  function L_map(el) {
    const m = window.L.map(el, { zoomControl: true }).setView([23.735, 86.415], 13);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    return m;
  }

  async function onNoteMic() {
    const btn = $('noteMic');
    if (btn.classList.contains('listening')) { Voice.stop(); return; }
    if (!Voice.canRecord) { toast('Recording not supported here'); return; }
    btn.classList.add('listening');
    $('noteLabel').textContent = 'Recording… tap to stop';
    try {
      const blob = await Voice.recorder({ maxMs: 60000 });
      noteAudio = await Voice.blobToBase64(blob);
      state.noteBlob = blob;
      $('notePlayback').src = URL.createObjectURL(blob);
      $('notePlayback').classList.remove('hidden');
      $('noteSend').disabled = !state.notePos;
    } catch (e) { toast(`Mic: ${e.message}`); }
    btn.classList.remove('listening');
    $('noteLabel').textContent = 'Record again';
  }

  async function sendNote() {
    if (!noteAudio || !state.notePos) return;
    $('noteSend').disabled = true;
    let transcript, hazards = [];
    if (state.health && state.health.keys.wispr && state.noteBlob && navigator.onLine) {
      try {
        $('noteLabel').textContent = 'Wispr se likh rahe hain…';
        transcript = await Voice.wisprTranscribe(state.noteBlob, 'other');
        if (transcript) hazards = (await api('/api/parse', { text: transcript, lang: 'hi', lat: state.notePos.lat, lng: state.notePos.lng })).parse.hazards;
      } catch { transcript = undefined; }
    }
    try {
      const out = await ReportQueue.submit({ source: 'voice-note', language: 'other', audio: noteAudio, transcript: transcript ? `[Voice note, auto-transcribed] ${transcript}` : undefined, lat: state.notePos.lat, lng: state.notePos.lng, hazards });
      noteAudio = null;
      $('notePlayback').classList.add('hidden');
      if (out.queued) location.hash = '#/ticket/queued';
      else { state.justCreated = { id: out.report.id, confirmation: out.confirmation }; location.hash = `#/ticket/${out.report.id}`; }
    } catch (e) { toast(e.message); $('noteSend').disabled = false; }
  }

  function route() {
    const h = location.hash || '#/';
    const views = ['home', 'confirm', 'ticket', 'status', 'voicenote'];
    let v = 'home';
    if (h.startsWith('#/confirm')) v = 'confirm';
    else if (h.startsWith('#/ticket/')) v = 'ticket';
    else if (h.startsWith('#/status')) v = 'status';
    else if (h.startsWith('#/voice-note')) v = 'voicenote';
    views.forEach(x => $(`view-${x}`).classList.toggle('hidden', x !== v));
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === v || (v !== 'status' && a.dataset.nav === 'home')));
    if (v === 'confirm') renderConfirm();
    if (v === 'ticket') renderTicket(decodeURIComponent(h.slice('#/ticket/'.length)));
    if (v === 'voicenote') initVoiceNote();
    if (v === 'home') { renderMine(); if (!state.previous) $('questionBox').classList.add('hidden'); }
    window.scrollTo(0, 0);
  }

  function updateOffline() {
    const n = ReportQueue.pending();
    const el = $('offlineBanner');
    if (!navigator.onLine) { el.textContent = '📴 ' + t('offline') + (n ? ` (${n} ${t('pending')})` : ''); el.classList.remove('hidden'); }
    else if (n) { el.textContent = `⏳ ${n} ${t('pending')}`; el.classList.remove('hidden'); }
    else el.classList.add('hidden');
  }

  ReportQueue.on(async ev => {
    updateOffline();
    if (ev.type === 'sent') {
      const msg = ev.confirmation;
      toast('📶 ' + msg, 6000);
      renderMine();
      if (location.hash === '#/ticket/queued') { state.justCreated = { id: ev.report.id, confirmation: msg }; location.hash = `#/ticket/${ev.report.id}`; }
      else Voice.speak(msg, L());
    }
  });

  async function init() {
    $('langs').addEventListener('click', e => {
      const b = e.target.closest('.lang');
      if (!b) return;
      setLang(b.dataset.lang);
      if (b.dataset.lang !== 'other') Voice.speak(T[b.dataset.lang].title, b.dataset.lang);
    });
    $('micBtn').onclick = onMic;
    $('typedSubmit').onclick = () => { const v = $('typed').value.trim(); if (v) { if (!state.previous) showTranscript(v); $('typed').value = ''; handleText(v); } };
    $('yesBtn').onclick = submitReport;
    $('noBtn').onclick = retry;
    $('confirmMic').onclick = () => { Voice.hush(); Voice.stop(); setTimeout(() => confirmByVoice(true), 150); };
    $('statusMic').onclick = onStatusMic;
    $('statusGo').onclick = () => lookup($('statusInput').value);
    $('statusInput').onkeydown = e => { if (e.key === 'Enter') lookup($('statusInput').value); };
    $('noteMic').onclick = onNoteMic;
    $('noteSend').onclick = sendNote;
    $('gpsBtn').onclick = () => navigator.geolocation && navigator.geolocation.getCurrentPosition(
      async pos => {
        state.coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        try {
          const { nearest } = await api(`/api/nearest?lat=${state.coords.lat}&lng=${state.coords.lng}`);
          if (nearest && state.parse) {
            Object.assign(state.parse, { locality: nearest.name, lat: state.coords.lat, lng: state.coords.lng });
            toast(`📍 ${nearest.name} (${nearest.distance < 1000 ? nearest.distance + ' m' : (nearest.distance / 1000).toFixed(1) + ' km'})`);
          } else toast('📍 Location mil gayi');
        } catch { toast('📍 Location mil gayi'); }
        renderConfirm();
      },
      () => toast('GPS nahi mila — list se chunein'), { timeout: 8000 });
    window.addEventListener('hashchange', route);

    applyLang();
    route();
    updateOffline();
    ReportQueue.flush();
    if (ReportQueue.mine().length) stream();

    try {
      state.health = await api('/api/health');
      const kb = $('keyBanner');
      const parts = [];
      parts.push(state.health.keys.wispr ? '<b>Speech:</b> Wispr Flow API' : '<b>Speech:</b> browser (Wispr key not set)');
      parts.push(state.health.keys.gemini ? '<b>Understanding:</b> rules + trained model + Gemini' : '<b>Understanding:</b> rules + trained model, offline (AI key not set)');
      kb.innerHTML = `ℹ️ <span>${parts.join(' · ')}</span>`;
      kb.classList.remove('hidden');
      if (!Voice.canListen && !state.health.keys.wispr) { kb.classList.add('warn'); kb.innerHTML += `<br><span>${t('noMic')}</span>`; }
    } catch {}
    try {
      state.localities = await api('/api/localities');
      $('placeSelect').innerHTML = `<option value="">—</option>` + state.localities.map(l => `<option>${l.name}</option>`).join('');
    } catch {}
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  init();
})();
