const { normalize, canon } = require('./normalize');
const { close } = require('./fuzzy');

const LANGS = ['hi', 'en', 'bn'];
const pick = (table, lang) => table[LANGS.includes(lang) ? lang : 'hi'];
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

const QUESTIONS = {
  crack: { hi: 'Kya daraar badh rahi hai?', en: 'Is the crack getting bigger?', bn: 'Phatol ki barchhe?' },
  smoke: { hi: 'Kya dhuan badh raha hai?', en: 'Is the smoke getting worse?', bn: 'Dhonya ki barchhe?' },
  fire: { hi: 'Kya aag badh rahi hai?', en: 'Is the fire spreading?', bn: 'Agun ki barchhe?' },
  subsidence: { hi: 'Kya zameen aur dhans rahi hai?', en: 'Is the ground sinking further?', bn: 'Mati ki aro dhose jachhe?' },
  heat: { hi: 'Kya zameen aur garam ho rahi hai?', en: 'Is the ground getting hotter?', bn: 'Mati ki aro gorom hochhe?' },
  gas: { hi: 'Kya gas ki badbu badh rahi hai?', en: 'Is the gas smell getting worse?', bn: 'Gaser gondho ki barchhe?' },
  any: { hi: 'Kya khatra badh raha hai?', en: 'Is the problem getting worse?', bn: 'Bipod ki barchhe?' }
};
const PROGRESS_HINT = { hi: '"Badh raha hai", "waisa hi hai" ya "theek ho gaya" boliye.', en: 'Say "worse", "same" or "fixed".', bn: '"Barchhe", "ek-i ache" ba "thik hoye gechhe" bolun.' };
const CLOSING = { hi: 'Aapki report hal ho gayi bataayi gayi hai. Kya ab theek hai? Haan ya nahi boliye.', en: 'Your report was marked resolved. Is it fine now? Say yes or no.', bn: 'Apnar report somadhan hoyechhe bola hoyechhe. Ekhon ki thik achhe? Hyan ba na bolun.' };
const ORDER = ['subsidence', 'fire', 'crack', 'gas', 'smoke', 'heat'];

function question(checkin, report, lang) {
  if (checkin.kind === 'closing') return pick(CLOSING, lang);
  const key = checkin.question || ORDER.find(h => report.hazards.includes(h)) || 'any';
  const ticket = `J B ${report.id.replace('JB-', '').replace(/^0+/, '')}`;
  const lead = { hi: `Ticket ${ticket}: `, en: `Ticket ${ticket}: `, bn: `Ticket ${ticket}: ` };
  return pick(lead, lang) + pick(QUESTIONS[key] || QUESTIONS.any, lang) + ' ' + pick(PROGRESS_HINT, lang);
}

const words = list => list.map(canon);
const WORSE = words(['badh', 'badha', 'badhi', 'badhe', 'zyada', 'jyada', 'bigad', 'bigda', 'faila', 'phail', 'worse', 'bigger', 'more', 'spreading', 'growing', 'increasing', 'beshi', 'barchhe', 'bere', 'barche', 'baraa']);
const FIXED = words(['theek', 'thik', 'band', 'khatam', 'ruk', 'ruka', 'fixed', 'solved', 'gone', 'stopped', 'fine', 'bhalo', 'sorted', 'normal']);
const SAME = words(['waisa', 'vaisa', 'same', 'utna', 'wahi', 'ekoi', 'eki', 'matoi', 'motoi', 'jaisa', 'unchanged']);
const YES = words(['haan', 'han', 'ha', 'haa', 'ji', 'yes', 'yeah', 'hyan', 'hya', 'bilkul', 'sahi']);
const NO = words(['nahi', 'nahin', 'na', 'no', 'not', 'mat', 'nope']);

const has = (tokens, list) => tokens.some(t => list.some(w => t === w || (w.length > 3 && close(t, w))));

function parseAnswer(input, kind = 'progress') {
  const text = String(input || '').trim().toLowerCase();
  const direct = { worse: 'worse', same: 'same', fixed: 'fixed', notfixed: 'notfixed', yes: 'yes', no: 'no' }[text];
  const { tokens } = normalize(text);
  const neg = direct === 'no' || has(tokens, NO);
  const yes = direct === 'yes' || has(tokens, YES);
  const worse = direct === 'worse' || has(tokens, WORSE);
  const fixed = direct === 'fixed' || has(tokens, FIXED);
  const same = direct === 'same' || has(tokens, SAME);
  if (kind === 'closing') {
    if (direct === 'notfixed' || neg || worse || same) return 'notfixed';
    if (fixed || yes) return 'fixed';
    return 'unclear';
  }
  if (direct === 'notfixed') return 'same';
  if (fixed && !neg) return 'fixed';
  if (worse && !neg) return 'worse';
  if (same || (neg && (worse || fixed))) return 'same';
  if (yes) return 'worse';
  if (neg) return 'same';
  return 'unclear';
}

const REPLY = {
  worse: { hi: 'Samajh gaye. Report ko aur zaroori kar diya gaya hai aur senior officer ko bataya gaya hai.', en: 'Understood. Your report is now more urgent and a senior officer has been told.', bn: 'Bujhechhi. Report aro joruri kora holo, senior officer-ke janano holo.' },
  same: { hi: 'Dhanyavaad. Hum thodi der baad phir poochhenge.', en: 'Thank you. We will check with you again later.', bn: 'Dhonnobad. Amra pore abar jiggesh korbo.' },
  fixed: { hi: 'Achhi baat hai. Ticket band kar diya gaya hai.', en: 'Good to hear. The ticket is now closed.', bn: 'Bhalo khobor. Ticket bondho kora holo.' },
  notfixed: { hi: 'Maaf kijiye. Ticket phir se khol diya gaya hai, team dobara dekhegi.', en: 'Sorry about that. The ticket has been reopened and a team will look again.', bn: 'Dukkhito. Ticket abar khola holo, team abar dekhbe.' },
  unclear: { hi: 'Samajh nahi aaya. Button dabaayein ya phir se boliye.', en: 'Sorry, I did not catch that. Tap a button or say it again.', bn: 'Bujhte parini. Button chapun ba abar bolun.' }
};

const reply = (outcome, lang) => pick(REPLY[outcome] || REPLY.unclear, lang);

const SAY = {
  low: { hi: 'Hum {hours} ghante baad aapse poochhenge ki haal kaisa hai.', en: 'We will check with you in {hours} hours.', bn: 'Amra {hours} ghonta pore apnar khobor nebo.' },
  merge: { hi: 'Aapke alawa {others} aur logon ne yahi bataya hai, isliye priority badha di gayi hai.', en: '{others} other people reported this too, so its priority has been raised.', bn: 'Apni chhara aro {others} jon eta janiyechhen, tai priority barano holo.' },
  merge1: { hi: 'Aapke alawa ek aur vyakti ne yahi bataya hai, isliye priority badha di gayi hai.', en: 'One other person reported this too, so its priority has been raised.', bn: 'Apni chhara aro ek jon eta janiyechhen, tai priority barano holo.' },
  medium: { hi: 'Paas ki team, {team}, ko bhejne ki taiyaari ho rahi hai.', en: 'The nearest team, {team}, is being lined up.', bn: 'Kachher team, {team}, pathanor byabostha hochhe.' },
  mediumNoTeam: { hi: 'Team ka intezaam ho raha hai.', en: 'A team is being arranged.', bn: 'Team-er byabostha hochhe.' },
  high: { hi: 'Yeh bahut zaroori hai. Officer ko turant bataya gaya hai.', en: 'This is urgent. An officer has been alerted right away.', bn: 'Eta khub joruri. Officer-ke ekhuni janano hoyechhe.' },
  review: { hi: 'Officer aapki report khud dekhenge.', en: 'An officer will look at your report personally.', bn: 'Officer nije apnar report dekhben.' }
};

const say = (key, lang, vars = {}) => fill(pick(SAY[key] || SAY.review, lang), vars);

const WARNING = {
  hi: 'Saavdhaan: {locality} mein kai logon ne khatra bataya hai. Us jagah se door rahein aur bachchon ko paas na jaane dein.',
  en: 'Warning: several people in {locality} have reported a hazard. Keep away from the spot and keep children away.',
  bn: 'Sabdhan: {locality}-e onek lok bipod janiyechhen. Oi jayga theke dure thakun, bachchader kachhe jete deben na.'
};

const warning = locality => Object.fromEntries(LANGS.map(l => [l, fill(WARNING[l], { locality })]));

module.exports = { question, parseAnswer, reply, say, warning, ORDER };
