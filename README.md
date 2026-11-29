# Jharia Bol

People living over the Jharia coalfield fires are usually the first to see the warning signs: smoke coming out of a crack, ground that's hot underfoot, a floor that starts to sink. Reporting any of it means finding the right office and filling in a form. Jharia Bol lets a resident report it by speaking in Hindi, Bengali or English. The report becomes a ticket on a live map for the officer, and the app speaks a confirmation back to the resident.

Built for **India Runs on Voice** (Round 2), theme: *Public infrastructure and civic services*.

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000** for the resident app and **http://localhost:3000/officer** for the officer dashboard.

You don't need a `.env` file or any API keys. Without Docker, use `npm install && npm start` (Node 22.5+).

## The core flow

1. The resident taps the mic and speaks: *"Bokapahari mein school ke peeche daraar se dhuan nikal raha hai, bachche wahan khelte hain."*
2. The app works out the hazard (crack + smoke), the place (Bokapahari, behind the school), who's at risk (children) and the urgency (High).
3. It reads that back aloud and the resident confirms by saying **"haan"** or **"nahi"**.
4. A ticket is created and spoken back: *"Ticket number J B 21."* The pin drops onto the officer's map immediately.
5. The officer sets a status and dictates a message to the resident (the notes box is made for Wispr Flow dictation). The resident's ticket screen updates and reads the message out loud.
6. Later, the resident can ask by voice, *"JB 21 ka kya hua?"*, and hear the latest status.

## What makes it work in Jharia

- **No keys needed.** Speech runs on the browser's built-in recognition (`hi-IN`, `bn-IN`, `en-IN`). Understanding runs on rules plus a small trained model that ships in the repo.
- **Asks instead of guessing.** If the hazard or place isn't clear, the app asks one short follow-up question by voice, such as *"Yeh kis jagah ki baat hai?"*.
- **Patchy network.** If there's no signal, the report is saved on the phone and sent automatically when the network comes back. Each report carries an id, so a retry never creates a duplicate.
- **Duplicates merge.** A second report of the same hazard in the same area within 72 hours joins the existing ticket and raises its priority. It doesn't start a new one.
- **"Pehle yahan jaayein."** The officer panel ranks areas by urgency, number of reports and how recent they are, so the officer knows where to send a team first.
- **Any language.** Choosing "Other" records a voice note (Khortha, Santhali, anything) and the resident taps the location on a map. The officer listens to the recording. With a Wispr key, the note is also transcribed.
- **Opens with no network.** It's an installable web app (PWA). Once opened, it loads again offline, and a report typed with no signal is saved, then understood and filed when the network returns.
- **GPS snaps to the nearest area.** Tapping 📍 turns raw coordinates into "Lodna" for the officer.
- **Nothing sits forgotten.** Open reports show how long they've been waiting. High-urgency reports waiting over 6 hours, or any report over 24 hours, are flagged overdue.
- **Hotspot alerts.** When 3 reports come from one area within 6 hours, the officer dashboard shows a red alert and can say it out loud in Hindi.
- **Status by voice, in Hindi numbers.** "जेबी बयालीस का क्या हुआ" finds ticket JB-0042.

## Optional keys

Copy `.env.example` to `.env` and fill in either key:

| Key | What it adds | Without it |
|---|---|---|
| `WISPR_API_KEY` | Resident speech is transcribed by the Wispr Flow API (16 kHz WAV, Jharia place names sent as `dictionary_context`) | Browser speech recognition |
| `GEMINI_API_KEY` | A second opinion on reports the offline parser isn't sure about | Rules + trained model only |
| `OFFICER_PIN` | Officer dashboard and officer API need this PIN | Dashboard is open |
| `DEMO_RESET` | `on` (default) shows a "Reset demo" button that restores the 20 sample reports; set `off` for real use | — |

A banner on the home screen shows which mode is active.

## How the understanding works

```
speech → text → normalize → rules + model vote → follow-up if unsure → read back → confirm
```

- `lib/normalize.js` transliterates Devanagari and Bengali script to Roman letters and evens out spelling, so "धुआं", "dhuaan" and "dhuan" all compare equal.
- `lib/fuzzy.js` lets a word match if it's one or two letters off ("darar" / "daraar"), as long as the first letter matches.
- `lib/classifier.js` is a logistic regression over character n-grams, trained by `scripts/train.js` on hand-written sentences in `data/train-sentences.csv` plus generated variations. Retrain with `npm run train`.
- `lib/parser.js` combines the two. If the keywords and the model agree, the hazard is accepted. If the model strongly disagrees with a keyword hit, it's marked unsure and the app asks.

## Tests and evaluation

```bash
npm test        # 33 tests: parsing, intents, priority, merging, alerts, and the HTTP API end to end
npm run eval    # accuracy on data/eval-sentences.csv, which is never used for training
```

The GitHub Actions workflow in `.github/workflows/ci.yml` runs the tests and the evaluation on every push, and also starts the app with `docker compose up --build` without any keys to make sure it boots.

Latest `npm run eval` (30 sentences):

| | Fully correct |
|---|---|
| Keyword rules only | 30/30 |
| Trained model only | 26/30 |
| Rules + model (what the app uses) | 30/30 |

Read these numbers with care. The evaluation sentences were written by the developer, who also wrote the word lists, so they flatter the keyword rules. The next step is a set of sentences spoken by people in Jharia.

## Project layout

```
server.js            Express API, live updates (Server-Sent Events), static files
lib/                 normalize, fuzzy, parser, classifier, urgency, intents,
                     dialogue, priority, dedupe, providers (Wispr/Gemini), db
data/                localities, word lists, training sentences, seed reports
public/              resident app (index.html) and officer dashboard (officer.html)
scripts/train.js     trains lib/model.json
scripts/eval.js      scores the parser on held-out sentences
tests/               node:test suites
```

## Known limits

- Locality coordinates are approximate and the list covers 20 areas. A real launch would use survey data from JRDA/BCCL.
- The model is trained on about 1,700 sentences, not real field reports. Collecting real reports and retraining is the next step.
- Browser speech recognition works best in Chrome, and it needs internet. With no network, residents type or record a voice note, and the app saves it for later.
- Santhali and Khortha voice notes are recorded and played back, not transcribed.
