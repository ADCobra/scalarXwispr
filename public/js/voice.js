(() => {
  const LOCALE = { hi: 'hi-IN', en: 'en-IN', bn: 'bn-IN' };
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function listen({ lang = 'hi', onInterim, maxMs = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!Recognition) return reject(new Error('no-recognition'));
      const rec = new Recognition();
      rec.lang = LOCALE[lang] || 'hi-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      let done = false;
      const finish = err => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        err && !finalText ? reject(err) : resolve(finalText.trim());
      };
      const timer = setTimeout(() => { try { rec.stop(); } catch {} }, maxMs);
      rec.onresult = e => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript + ' ';
          else interim += r[0].transcript;
        }
        onInterim && onInterim(finalText, interim);
      };
      rec.onerror = e => finish(new Error(e.error || 'speech-error'));
      rec.onend = () => finish(finalText ? null : new Error('no-speech'));
      listen.current = rec;
      rec.start();
    });
  }

  function stop() {
    try { listen.current && listen.current.stop(); } catch {}
    try { recorder.current && recorder.current.state === 'recording' && recorder.current.stop(); } catch {}
  }

  function pickVoice(lang) {
    const voices = speechSynthesis.getVoices();
    const want = LOCALE[lang] || 'hi-IN';
    return voices.find(v => v.lang === want) || voices.find(v => v.lang.startsWith(want.slice(0, 2))) || (lang !== 'en' && voices.find(v => v.lang === 'hi-IN')) || null;
  }

  function speak(text, lang = 'hi') {
    return new Promise(resolve => {
      if (!('speechSynthesis' in window) || !text) return resolve();
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(lang);
      if (v) u.voice = v;
      u.lang = (v && v.lang) || LOCALE[lang] || 'hi-IN';
      u.rate = 0.95;
      let settled = false;
      const end = () => { if (!settled) { settled = true; resolve(); } };
      u.onend = end;
      u.onerror = end;
      setTimeout(end, Math.min(20000, 1500 + text.length * 90));
      speechSynthesis.speak(u);
    });
  }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();

  function recorder({ maxMs = 15000 } = {}) {
    return new Promise(async (resolve, reject) => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        const chunks = [];
        mr.ondataavailable = e => e.data.size && chunks.push(e.data);
        mr.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          resolve(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
        };
        recorder.current = mr;
        mr.start();
        setTimeout(() => mr.state === 'recording' && mr.stop(), maxMs);
      } catch (e) { reject(e); }
    });
  }

  async function toWav16k(blob) {
    const buf = await blob.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await ctx.decodeAudioData(buf);
    ctx.close();
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([out], { type: 'audio/wav' });
  }

  const blobToBase64 = blob => new Promise(res => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsDataURL(blob);
  });

  async function wisprTranscribe(blob, lang) {
    const wav = await toWav16k(blob);
    const b64 = (await blobToBase64(wav)).split(',')[1];
    const res = await fetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: b64, lang }) });
    if (!res.ok) throw new Error((await res.json()).error || 'wispr failed');
    return (await res.json()).text;
  }

  window.Voice = {
    canListen: !!Recognition,
    canRecord: !!(navigator.mediaDevices && window.MediaRecorder),
    listen, stop, speak, recorder, wisprTranscribe, blobToBase64,
    speaking: () => 'speechSynthesis' in window && speechSynthesis.speaking,
    hush: () => { try { speechSynthesis.cancel(); } catch {} }
  };
})();
