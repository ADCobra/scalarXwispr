const DEVA = {
  vowels: { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e' },
  matras: { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॉ': 'o' },
  consonants: {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
    'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
    'क़': 'k', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y'
  },
  nukta: { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f' },
  signs: { 'ं': 'n', 'ँ': 'n', 'ः': 'h' },
  virama: '्', nuktaSign: '़', digitBase: 0x0966
};

const BENG = {
  vowels: { 'অ': 'a', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou' },
  matras: { 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou' },
  consonants: {
    'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
    'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
    'প': 'p', 'ফ': 'ph', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l',
    'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't'
  },
  nukta: { 'ড': 'r', 'ঢ': 'rh', 'য': 'y' },
  signs: { 'ং': 'ng', 'ঁ': 'n', 'ঃ': 'h' },
  virama: '্', nuktaSign: '়', digitBase: 0x09E6
};

const isWordChar = ch => /[\p{L}\p{M}\p{N}]/u.test(ch);

function transliterateWith(text, s) {
  let out = '';
  let pending = false;
  const chars = [...text.normalize('NFC')];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (s.consonants[ch]) {
      if (pending) out += 'a';
      out += s.consonants[ch];
      pending = true;
      if (next === s.nuktaSign && s.nukta[ch]) {
        out = out.slice(0, -s.consonants[ch].length) + s.nukta[ch];
        i++;
      }
      continue;
    }
    if (s.matras[ch]) { out += s.matras[ch]; pending = false; continue; }
    if (ch === s.virama) { pending = false; continue; }
    if (ch === s.nuktaSign) continue;
    if (s.signs[ch]) {
      if (pending) out += 'a';
      out += s.signs[ch];
      pending = false;
      continue;
    }
    const code = ch.codePointAt(0);
    const word = isWordChar(ch);
    if (pending) {
      if (word && !s.vowels[ch] && !(code >= s.digitBase && code < s.digitBase + 10)) out += 'a';
      pending = false;
    }
    if (s.vowels[ch]) { out += s.vowels[ch]; continue; }
    if (code >= s.digitBase && code < s.digitBase + 10) { out += String(code - s.digitBase); continue; }
    out += ch;
  }
  return out;
}

function transliterate(text) {
  let t = String(text || '');
  if (/[ऀ-ॿ]/.test(t)) t = transliterateWith(t, DEVA);
  if (/[ঀ-৿]/.test(t)) t = transliterateWith(t, BENG);
  return t;
}

function canon(word) {
  return word
    .replace(/aa+/g, 'a').replace(/ee+|ii+/g, 'i').replace(/oo+|uu+/g, 'u')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/ph/g, 'f').replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1');
}

function tokenize(text) {
  return transliterate(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function normalize(text) {
  const raw = tokenize(text);
  return { raw, tokens: raw.map(canon), roman: raw.join(' ') };
}

function detectScript(text) {
  const t = String(text || '');
  if (/[ঀ-৿]/.test(t)) return 'bn';
  if (/[ऀ-ॿ]/.test(t)) return 'hi';
  return 'latin';
}

module.exports = { transliterate, canon, tokenize, normalize, detectScript };
