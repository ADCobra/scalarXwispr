const fs = require('fs');
const path = require('path');
const { grams } = require('../lib/classifier');

const THRESH = Number(process.env.THRESH || 0.5);
const LABELS = ['smoke', 'fire', 'crack', 'subsidence', 'heat', 'gas'];

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = arr => arr[Math.floor(rand() * arr.length)];

const phrases = {
  smoke: ['dhuan nikal raha hai', 'dhuaan uth raha hai', 'dhuye ka gubaar', 'kaala dhuan aa raha', 'dhuen se bhar gaya', 'safed dhuan', 'smoke coming out', 'धुआं निकल रहा है', 'धुएं का गुबार', 'ধোঁয়া বের হচ্ছে', 'dhuan hi dhuan hai', 'dhuyein ki lakeer'],
  fire: ['aag lagi hai', 'aag ki lapat', 'zameen jal rahi hai', 'angaare dikh rahe', 'aag sulag rahi', 'lapten nikal rahi', 'fire in the ground', 'flames visible', 'आग लगी है', 'आग की लपटें', 'আগুন জ্বলছে', 'koyla jal raha hai'],
  crack: ['daraar aa gayi', 'darar pad gayi', 'zameen phat gayi', 'deewar mein darare', 'lambi daraar', 'crack in the ground', 'floor cracked', 'दरार आ गई', 'ज़मीन फट गई', 'মাটিতে ফাটল', 'farsh mein daraar', 'chhat phat gayi'],
  subsidence: ['zameen dhans gayi', 'bada gadda ho gaya', 'sadak neeche chali gayi', 'zameen baith gayi', 'khaddha ban gaya', 'ground is sinking', 'road collapsed', 'ज़मीन धंस गई', 'गड्ढा बन गया', 'রাস্তায় ধস', 'neev baith gayi', 'farsh dhasak gaya'],
  heat: ['mitti garam hai', 'zameen tap rahi hai', 'bhaap nikal rahi', 'garam hawa aa rahi', 'patthar garam hain', 'ground is very hot', 'steam rising', 'मिट्टी गरम है', 'भाप निकल रही', 'মাটি খুব গরম', 'pair jal rahe garmi se', 'farsh tap raha'],
  gas: ['gas ki badbu', 'saans lene mein dikkat', 'dam ghut raha', 'ajeeb gandh aa rahi', 'khansi aa rahi sabko', 'gas smell', 'cannot breathe properly', 'गैस की बदबू', 'सांस लेने में तकलीफ', 'গ্যাসের গন্ধ', 'chakkar aa raha hai', 'zehreeli hawa']
};

const places = ['Bokapahari mein', 'Lodna ke paas', 'Bhowra mein', 'school ke peeche', 'mandir ke saamne', 'ghar ke aangan mein', 'station road par', 'basti mein', 'near the market', 'colliery ke paas', 'Lilori ke paas', 'khet mein', 'झरिया में', 'स्कूल के पीछे', 'বাড়ির পাশে', ''];
const extras = ['bachche wahan khelte hain', 'log dare hue hain', 'abhi turant dekhiye', 'kal se badh raha hai', 'please help', 'buzurg rehte hain paas mein', 'बच्चे खेलते हैं', 'জলদি আসুন', '', '', ''];
const neutral = ['aaj mausam achha hai', 'paani ki supply band hai', 'bijli nahi aa rahi', 'road par traffic hai', 'school kal band rahega', 'ration nahi mila', 'nali saaf nahi hui', 'street light kharab hai', 'आज बाजार बंद है', 'পানি নেই', 'doctor nahi aaye', 'bus late aayi', 'kuch ajeeb ho raha hai', 'ajeeb si awaaz aa rahi hai', 'bahut dikkat ho rahi hai', 'kuch samajh nahi aa raha', 'please jaldi aaiye', 'yahan problem hai', 'something strange is happening', 'कुछ अजीब हो रहा है', 'kya karein samajh nahi aata', 'humari madad kijiye'];

function loadHandWritten() {
  const file = path.join(__dirname, '..', 'data', 'train-sentences.csv');
  return fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map(line => {
    const [text, labels] = line.split('|');
    return { text, labels: labels.split(',').map(s => s.trim()) };
  });
}

function loadCorrections() {
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'storage');
  const byText = new Map();
  const add = (text, labels) => {
    if (!text || !text.trim()) return;
    byText.set(text.trim(), { text: text.trim(), labels: labels.filter(l => LABELS.includes(l)) });
  };
  const dbFile = path.join(dir, 'jharia-bol.db');
  if (fs.existsSync(dbFile)) {
    try {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(dbFile);
      for (const r of db.prepare('SELECT transcript, labels FROM corrections ORDER BY id').all()) add(r.transcript, JSON.parse(r.labels));
      db.close();
    } catch {}
  }
  const csv = path.join(dir, 'corrections.csv');
  if (fs.existsSync(csv)) {
    for (const line of fs.readFileSync(csv, 'utf8').trim().split(/\r?\n/).slice(1)) {
      const [text, labels = ''] = line.split('|');
      add(text, labels.split(',').map(x => x.trim()).filter(Boolean));
    }
  }
  return [...byText.values()];
}

function synth(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const k = rand() < 0.65 ? 1 : 2;
    const labels = new Set();
    while (labels.size < k) labels.add(pick(LABELS));
    const parts = [pick(places), ...[...labels].map(l => pick(phrases[l])), pick(extras)];
    if (rand() < 0.3) parts.push(pick(neutral));
    out.push({ text: parts.filter(Boolean).join(' '), labels: [...labels] });
  }
  for (let i = 0; i < count / 6; i++) out.push({ text: `${pick(places)} ${pick(neutral)} ${pick(extras)}`, labels: [] });
  return out;
}

function train(data) {
  const vocab = {};
  const counts = new Map();
  const docs = data.map(d => {
    const g = [...new Set(grams(d.text))];
    for (const x of g) counts.set(x, (counts.get(x) || 0) + 1);
    return { g, labels: new Set(d.labels) };
  });
  let id = 0;
  for (const [g, c] of counts) if (c >= 2) vocab[g] = id++;
  for (const d of docs) d.idx = d.g.map(x => vocab[x]).filter(x => x !== undefined);
  const V = id;
  const classes = {};
  for (const label of LABELS) {
    const w = new Float64Array(V);
    let b = 0;
    const lr = 0.15, l2 = 1e-4;
    for (let epoch = 0; epoch < 25; epoch++) {
      const order = docs.map((_, i) => i).sort(() => rand() - 0.5);
      for (const i of order) {
        const d = docs[i];
        let z = b;
        for (const k of d.idx) z += w[k];
        const p = 1 / (1 + Math.exp(-z));
        const err = (d.labels.has(label) ? 1 : 0) - p;
        b += lr * err;
        for (const k of d.idx) w[k] += lr * (err - l2 * w[k]);
      }
    }
    classes[label] = { bias: Math.round(b * 1e4) / 1e4, w: Array.from(w, v => Math.round(v * 1e4) / 1e4) };
  }
  return { version: 2, labels: LABELS, trainedOn: docs.length, vocab, classes };
}

function evaluate(model, data) {
  const { predict } = require('../lib/classifier');
  let tp = 0, fp = 0, fn = 0;
  for (const d of data) {
    const p = predict(d.text);
    for (const l of LABELS) {
      const yes = p[l] > THRESH, truth = d.labels.includes(l);
      if (yes && truth) tp++; else if (yes) fp++; else if (truth) fn++;
    }
  }
  const prec = tp / (tp + fp || 1), rec = tp / (tp + fn || 1);
  return { precision: prec.toFixed(3), recall: rec.toFixed(3), f1: (2 * prec * rec / (prec + rec || 1)).toFixed(3) };
}

const CORRECTION_WEIGHT = 3;
const hand = loadHandWritten();
const corrections = loadCorrections();
const fromOfficers = Array.from({ length: CORRECTION_WEIGHT }, () => corrections).flat();
const synthetic = synth(1400);
const holdout = hand.filter((_, i) => i % 5 === 0);
const trainSet = [...hand.filter((_, i) => i % 5 !== 0), ...synthetic, ...hand.filter((_, i) => i % 5 !== 0)];

const out = process.env.MODEL_PATH || path.join(__dirname, '..', 'lib', 'model.json');
fs.writeFileSync(out, JSON.stringify(train(trainSet)));
const metrics = evaluate(null, holdout);

const full = train([...hand, ...hand, ...synthetic, ...fromOfficers]);
full.corrections = corrections.length;
fs.writeFileSync(out, JSON.stringify(full));
console.log(`trained on ${full.trainedOn} sentences, vocab ${Object.keys(full.vocab).length}`);
console.log(`officer corrections used: ${corrections.length}${corrections.length ? ` (each counted ${CORRECTION_WEIGHT}x)` : ''}`);
console.log(`held-out hand-written sentences (${holdout.length}):`, metrics);
