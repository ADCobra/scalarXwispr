const { normalize, canon } = require('./normalize');
const { close } = require('./fuzzy');

const YES = ['haan', 'han', 'ha', 'haa', 'ji', 'sahi', 'theek', 'thik', 'bilkul', 'yes', 'yeah', 'correct', 'right', 'ok', 'okay', 'hyan', 'hya', 'hjan', 'hja', 'thikache', 'achha', 'acha', 'sach'];
const NO = ['nahi', 'nahin', 'na', 'no', 'galat', 'mat', 'nope', 'wrong', 'dobara', 'phir', 'firse', 'abar', 'thik na'];
const STATUS = ['kya', 'hua', 'status', 'ticket', 'kahan', 'update', 'report', 'khabar', 'ki', 'holo', 'haal', 'hal'];
const JB = /\b(jb|j\s*b|je+bi+|je+be+|jebi)\b/;

const HINDI_NUMBERS = 'ek do teen char paanch chhah saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnees bees ikkees baees teees chaubees pachchees chhabbees sattaees atthaees untees tees ikattees battees taintees chauntees paintees chhattees saintees adtees untaalees chaalees iktaalees bayaalees taintaalees chavaalees paintaalees chhiyaalees saintaalees adtaalees unchaas pachaas ikyaavan baavan tirpan chauvan pachpan chhappan sattaavan atthaavan unsath saath iksath baasath tirsath chaunsath painsath chhiyaasath sadsath adsath unhattar sattar ikhattar bahattar tihattar chauhattar pachhattar chhihattar satattar athhattar unaasi assi ikyaasi bayaasi tiraasi chauraasi pachaasi chhiyaasi sattaasi atthaasi navaasi nabbe ikyaanave baanave tiraanave chauraanave pachaanave chhiyaanave sattaanave atthaanave ninyaanave sau'.split(' ');
const NUM_WORDS = Object.fromEntries([
  ...HINDI_NUMBERS.map((w, i) => [canon(w), i + 1]),
  ['chhe', 6], ['che', 6], ['sat', 7], ['ath', 8], ['panch', 5], ['bayalis', 42], ['shunya', 0], ['jiro', 0],
  ...'zero one two three four five six seven eight nine ten'.split(' ').map((w, i) => [w, i])
].map(([k, v]) => [canon(k), v]));

const has = (tokens, words) => tokens.some(t => words.some(w => close(t, w)));

function ticketNumber(raw) {
  const joined = raw.join(' ');
  const direct = /(?:jb|je+bi+|je+be+|j\s*b)\s*-?\s*(\d{1,5})/.exec(joined);
  if (direct) return Number(direct[1]);
  const digits = /\b(\d{1,5})\b/.exec(joined);
  if (digits) return Number(digits[1]);
  const spoken = raw.map(t => NUM_WORDS[canon(t)]).filter(n => n !== undefined);
  if (spoken.length) return Number(spoken.join(''));
  return null;
}

function detect(text) {
  const { tokens, raw } = normalize(text);
  if (!tokens.length) return { intent: 'unknown' };
  const num = ticketNumber(raw);
  if (num !== null && (has(tokens, STATUS) || JB.test(raw.join(' ')))) {
    return { intent: 'status', ticket: `JB-${String(num).padStart(4, '0')}` };
  }
  const yes = has(tokens.slice(0, 4), YES);
  const no = has(tokens.slice(0, 4), NO);
  if (no) return { intent: 'no' };
  if (yes) return { intent: 'yes' };
  return { intent: 'unknown' };
}

module.exports = { detect, ticketNumber };
