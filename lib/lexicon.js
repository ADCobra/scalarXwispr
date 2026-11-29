const path = require('path');
const { tokenize, canon } = require('./normalize');

const raw = require(path.join(__dirname, '..', 'data', 'lexicon.json'));
const localitiesRaw = require(path.join(__dirname, '..', 'data', 'localities.json'));

const prep = phrase => tokenize(phrase).map(canon);

const hazards = Object.fromEntries(
  Object.entries(raw.hazards).map(([k, words]) => [k, words.map(prep)])
);
const people = Object.fromEntries(
  Object.entries(raw.people).map(([k, words]) => [k, words.map(prep)])
);
const urgency = raw.urgency.map(prep);
const landmarks = raw.landmarks.map(w => ({ word: w, tokens: prep(w) }));
const localities = localitiesRaw.map(l => ({ ...l, keys: l.aliases.map(prep) }));

module.exports = { hazards, people, urgency, landmarks, localities, localitiesRaw };
