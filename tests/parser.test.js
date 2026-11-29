const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../lib/parser');
const { normalize } = require('../lib/normalize');

const cases = [
  ['Bokapahari mein school ke peeche zameen mein daraar aa gayi hai, dhuan nikal raha hai, bachche wahan khelte hain', ['crack', 'smoke'], 'Bokapahari', 'High'],
  ['स्कूल के पीछे ज़मीन में दरार आ गई है और धुआं निकल रहा है', ['crack', 'smoke'], null],
  ['लोदना में घर के सामने ज़मीन धंस गई है, बहुत खतरा है, तुरंत आइए', ['subsidence'], 'Lodna', 'High'],
  ['Lodhna me ghar ke saamne zamin dhasak gayi', ['subsidence'], 'Lodna'],
  ['Jealgora তে মাটিতে ফাটল, ধোঁয়া বের হচ্ছে', ['crack', 'smoke'], 'Jealgora'],
  ['The ground near the temple in Kujama is very hot and there is a gas smell', ['heat', 'gas'], 'Kujama'],
  ['Lilori ke paas khet se safed dhuaan uth raha hai', ['smoke'], 'Lilori Pathra'],
  ['darar se garam bhaap nikal rahi hai Tisra mein', ['crack', 'heat'], 'Tisra'],
  ['koyla neeche se jal raha hai, angaare dikh rahe hain, Kusunda', ['fire'], 'Kusunda'],
  ['Bhaura station road par bada gaddha ho gaya', ['subsidence'], 'Bhowra'],
  ['mitti itni garam hai ki chappal pighal rahi hai', ['heat'], null],
  ['basti mein badboo aa rahi hai, saans lene mein dikkat', ['gas'], null],
  ['dhuyein ki lakeer zameen se uth rahi Ghanudih mein', ['smoke'], 'Ghanudih'],
  ['ghar ki deewar mein lambi darare pad gayi hain', ['crack'], null]
];

for (const [text, hazards, locality, urgency] of cases) {
  test(`parse: ${text.slice(0, 48)}`, () => {
    const p = parse(text);
    for (const h of hazards) assert.ok(p.hazards.includes(h), `expected ${h} in ${p.hazards}`);
    assert.strictEqual(p.hazards.length, hazards.length, `got ${p.hazards}`);
    assert.strictEqual(p.locality, locality);
    if (urgency) assert.strictEqual(p.urgency, urgency);
  });
}

test('non-hazard text asks for clarification instead of guessing', () => {
  for (const text of ['paani ki supply band hai', 'kuch ajeeb ho raha hai', 'yahan problem hai jaldi aaiye']) {
    const p = parse(text);
    assert.deepStrictEqual(p.hazards, [], text);
    assert.ok(p.missing.includes('hazard'));
    assert.ok(p.needsClarification);
  }
});

test('missing place is flagged', () => {
  const p = parse('zameen se aag nikal rahi hai');
  assert.ok(p.missing.includes('place'));
  assert.ok(!parse('zameen se aag nikal rahi hai', { hasCoords: true }).missing.includes('place'));
});

test('children near a hazard raise urgency', () => {
  assert.ok(parse('Bera mein daraar hai bachche khelte hain').points > parse('Bera mein daraar hai').points);
});

test('devanagari and bengali are transliterated', () => {
  assert.strictEqual(normalize('धुआं').tokens[0], 'dhuan');
  assert.strictEqual(normalize('দরার').tokens.length, 1);
  assert.strictEqual(normalize('ফাটল').tokens[0], 'fatal');
});
