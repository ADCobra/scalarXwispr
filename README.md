# Jharia Bol

People living over the Jharia coalfield fires are usually the first to see the warning signs: smoke coming out of a crack, ground that's hot underfoot, a floor that starts to sink. Reporting any of it means finding the right office and filling in a form. Jharia Bol lets a resident report it by speaking in Hindi, Bengali or English. The report becomes a ticket on a live map for the officer, and the app speaks a confirmation back to the resident.

Built for **India Runs on Voice** (Round 2), theme: *Public infrastructure and civic services*.

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000** for the resident app and **http://localhost:3000/officer** for the officer dashboard. **http://localhost:3000/how** explains the whole system on one page, with flowcharts of the resident flow, the agent's decisions and the satellite pipeline, and a live list of which data is real.

You don't need a `.env` file or any API keys. Without Docker, use `npm install && npm start` (Node 22.13+, where `node:sqlite` works without a flag).

To watch the AI agent's timers in a short demo, speed up its clock: `AGENT_TIME_SCALE=60 docker compose up --build` (30 minutes then pass in 30 seconds).

## Real NASA satellite data

The project ships with real satellite layers in `data/layers/`:

- **NASA FIRMS active fires:** 678 VIIRS detections, 23–29 Nov 2026 (`firms.json`).
- **NASA/USGS Landsat 8/9 surface heat:** 6 scenes, Dec 2025 – Apr 2026 (`lst.json`).
- **Sentinel-1 ground sinking:** 8 pairs, Jan – Apr 2026, processed by the Alaska Satellite Facility, NASA's radar data centre (`insar.json`).

**[NASA_SATELLITE_DATA.md](NASA_SATELLITE_DATA.md)** lists each file with its source, scene IDs and dates, and says where to see it in the app.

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

## The AI agent (human in the loop)

An agent handles every report from start to finish. The officer supervises it and approves anything high-impact.

```
new or merged report → understand → verify → decide → act → schedule a follow-up
```

- **Understand:** hazards, place, people at risk and how sure the parser is.
- **Verify:** other open reports in the same area in the last 6 hours, whether the area is a hotspot, how many people merged into the ticket.
- **Decide:** the autonomy policy below (`lib/policy.js`, pure rules, so it works offline).
- **Act:** every action goes into the "Agent activity" feed with a short reason, such as *"High: ground sinking + children nearby + 3 reports in 6h"*.
- **Follow up:** the agent schedules a check-in and asks the resident by voice.

| Situation | What the agent does | Officer |
|---|---|---|
| Low urgency | Files it, tells the resident when it will check back, schedules a check-in (24 h) | Nothing to do |
| Repeat report (merged) | Merges it, raises priority, tells the resident how many others reported it | Nothing to do |
| Medium urgency | Proposes the nearest free field team and warns residents with open tickets in that locality | Auto-approved after `AUTO_APPROVE_MIN` (30) if the officer doesn't respond |
| High / hotspot / children or school at risk | Prepares a plan: send the team, warn the area, suggest a barricade | **Must approve.** Not handled within `ESCALATE_MIN` (15) → marked "Escalated to senior officer" and broadcast |
| Not sure what it heard | Asks the resident a follow-up first; if still unclear, puts it in the officer's review queue | Reviews, corrects or dismisses |

**Field teams.** `data/teams.json` holds 4 simulated teams. The agent picks the nearest free one, marks it busy, and frees it when the ticket is resolved.

**Check-ins (resident side, voice first).** When a check-in is due, the resident's ticket screen shows and speaks a question about their hazard, e.g. *"Kya daraar badh rahi hai?"*, in Hindi, Bengali or English. They answer by voice or with buttons:
- *worse* → the agent re-scores the ticket and escalates it
- *same* → it asks again later
- *fixed* → the ticket closes and the team is freed

When an officer marks a ticket Resolved, the resident is asked *"Kya ab theek hai?"*. A *"nahi"* reopens it, and the agent handles it again.

**Neighbour warnings.** When a locality becomes a hotspot, or the agent warns an area, residents with open tickets there hear a spoken warning on their ticket screen.

**Officer dashboard.** It has an "Approvals waiting" panel (Approve / Edit team / Reject, with a live countdown to auto-approval or escalation), a live "Agent activity" feed, an **Autopilot** switch, the assigned team on every ticket, and an "Ask resident now" button in the ticket drawer.

**Autopilot off** means no proposal is approved without the officer. The agent still files, merges and schedules check-ins, and high-risk plans still escalate, since escalation only notifies a senior officer.

**Gemini, optional.** With `GEMINI_API_KEY`, Gemini rewrites the action plan text for the officer. Without it, the plan comes from a template and the card says *"GEMINI_API_KEY not set"*. Gemini never makes the decision. The rules do.

**Privacy.** Officer streams get everything. A resident's stream only gets events about the tickets on that phone (status, check-in questions) and warnings for their area, never other people's transcripts.

| Agent setting | Default | What it does |
|---|---|---|
| `AUTO_APPROVE_MIN` | 30 | Minutes before a medium-risk team proposal approves itself |
| `ESCALATE_MIN` | 15 | Minutes before an unhandled high-risk plan escalates |
| `CHECKIN_MIN` | 1440 | Minutes before a low-risk report gets its check-in (after a team is sent, the check-in comes at 2 h) |
| `AGENT_TIME_SCALE` | 1 | Speeds up the agent clock for demos; 60 makes 30 minutes pass in 30 seconds |

## The model learns from officers

1. In the ticket drawer the officer toggles the detected hazard chips and presses **Save hazards**. Each correction (transcript + corrected labels) goes into the `corrections` table. Earlier agent actions on that ticket are tagged *"corrected by officer"* in the feed, and the agent re-decides with the corrected labels.
2. `scripts/train.js` adds the corrections to the hand-written training data (each counted 3×). It reads them from the database in `DATA_DIR`, or from an exported `storage/corrections.csv` (`text|labels`).
3. **Retrain model** on the officer page runs training in a child process, reloads the model in the running server without a restart, and shows the evaluation before and after.

## Satellite evidence

Residents tell us what they see. Satellites can back them up. Four layers are read from `data/layers/` (or `LAYERS_DIR`), each on the same 250 m grid over the Jharia coalfield (lat 23.67–23.80, lng 86.36–86.48, 58 × 49 cells, `data/layers/grid.json`):

| Layer | File | Made by | Shipped in this zip? |
|---|---|---|---|
| Land surface temperature anomaly | `lst.json` | `scripts/satellite/landsat_lst.py` — Landsat 8/9 Collection 2 Level-2 `ST_B10` from Microsoft Planetary Computer, QA_PIXEL cloud/shadow mask, converted to °C, per-cell median across scenes, anomaly against the area median, flagged at +4 °C | **Yes, real** — 6 scenes, 14 Dec 2025 – 13 Apr 2026, scene IDs in the file |
| Ground movement (InSAR) | `insar.json` | `scripts/satellite/insar_subsidence.py` — Sentinel-1 pairs ordered from ASF HyP3 (`INSAR_GAMMA`), line-of-sight displacement in mm, low-coherence pixels masked, least-squares velocity in mm/yr | **Yes, real** — 8 Sentinel-1A pairs (track 85), 17 Jan – 23 Apr 2026, processed by ASF HyP3; granule IDs in the file |
| Active fire | `firms.json` | `scripts/satellite/firms_snapshot.py` — NASA FIRMS VIIRS 375 m detections for the box, last 1–10 days | **Yes, real** — 678 NOAA-20/NOAA-21 detections, 23–29 Nov 2026, from NASA's public 7-day files (no key) |
| Known fire zones | `fire_zones.json` | `scripts/satellite/convert_fire_zones.py` — converts georeferenced polygons (e.g. from the OpenCV coal-fire project) into the layer format | No — ships **empty**. Boundaries are never drawn by hand or invented |

Every layer file carries provenance: source, product, scene or granule IDs with dates, processing method, script and `generated_at`. The app refuses a file without it. A missing layer is shown as **"Satellite layer not generated yet"** and is left out of every score — it is never treated as zero.

**Where it shows up**

- **Resident ticket screen:** one short spoken line in Hindi, English or Bengali, e.g. "Satellite shows hot ground nearby. It matches what you reported." The 🔊 Listen button reads it out.
- **Officer drawer:** every finding with its numbers ("Landsat: +6.2 °C above area median in this cell (6 scenes, 2025-12-14 to 2026-04-13)", "Sentinel-1: −18 mm/yr ground movement (line of sight, 8 pairs, …)"), whether it matches the reported hazard, and the full provenance.
- **Officer map:** toggle LST anomaly, InSAR velocity, FIRMS points, fire zones and the risk index. Each has a legend, and every cell or point opens a popup with its provenance. Layers built from test fixtures are tagged **TEST DATA**.
- **Agent reasoning and priority:** within 300 m of a report, a satellite signal that matches the reported hazard adds urgency points — heat +2 (for heat/fire/smoke/gas), subsidence +3 (for sinking/cracks, velocity beyond the noise threshold below), FIRMS +2 (for fire/smoke/heat), fire zone +1, capped at +4. The agent's reason then ends with "Residents and satellite agree (…)", and the boost is logged with these weights in the agent feed.

**Generate the real layers on your Mac** (Python 3.10+):

```bash
cd jharia-bol
python3 -m venv .venv && source .venv/bin/activate
pip install -r scripts/satellite/requirements.txt

# 1. Landsat heat — no account. About 1 minute.
python scripts/satellite/landsat_lst.py --start 2025-12-01 --end 2026-04-30

# 2. Active fire — no key needed: without FIRMS_MAP_KEY it reads NASA's public 7-day files. Seconds to run.
#    With a free key (https://firms.modaps.eosdis.nasa.gov/api/map_key/) you can pick 1–10 days instead.
python scripts/satellite/firms_snapshot.py

# 3. InSAR — free NASA Earthdata login (https://urs.earthdata.nasa.gov), then accept the ASF terms once at https://search.asf.alaska.edu.
#    Submits 8 Sentinel-1 pairs to HyP3. Processing takes 1–3 hours on ASF's side; downloads are about 1 GB.
export EARTHDATA_USERNAME=you EARTHDATA_PASSWORD=secret
python scripts/satellite/insar_subsidence.py --start 2025-10-01 --end 2026-04-30 --pairs 8
#    If it stops or times out, run it again with --resume: it picks up the same jobs from storage/insar-state.json.

# 4. Fire zones — only if you have real georeferenced polygons (GeoJSON, EPSG:4326)
python scripts/satellite/convert_fire_zones.py zones.geojson --source "..." --product "..." --scene SCENE_ID:2024-03-05 --method "..."
```

Then restart the app, or `POST /api/layers/reload` with the officer PIN. Credentials are read from the environment only and never written to any file. Every script has `--dry-run`, which runs on the clearly named fixtures in `tests/fixtures/satellite/` and refuses to write into `data/layers/`.

**InSAR noise threshold.** Over a few months, Sentinel-1 velocities carry real atmospheric and unwrapping noise, so a fixed cut-off would flag noise as sinking. The app measures the noise from the layer itself: a robust spread of all cell velocities (1.4826 × median absolute deviation). A cell counts as sinking only below twice that, and never above −10 mm/yr. In the shipped layer the noise is ±18.8 mm/yr, so only the 50 cells sinking faster than −37.7 mm/yr count, most of them on the north-western mining belt. On the map, cells inside the noise are drawn faint and their popup says "within the noise level — not counted".

**Limits.** Landsat measures daytime surface temperature, not fire depth. Bare overburden, open pits and roofs also run hot, so a heat anomaly says "look here", not "fire here". The 16-day revisit and cloud cover leave gaps. InSAR is line-of-sight movement relative to a reference area: it is not vertical, not GPS-validated, and decorrelates over fast-changing mine surfaces (those cells are masked, not zeroed). The shipped InSAR covers only about three months from one orbit track, so seasonal and atmospheric effects are not averaged out. FIRMS pixels are 375 m and miss smouldering underground fires, so "no detection" does not mean "no fire". The layers are snapshots, and their dates are always shown.

## Risk index vs. trained model

The officer sidebar's **🛰️ Inspect first** list and the risk heatmap layer use an explainable **risk index** per grid cell. It is labelled everywhere as **"Risk index — not a trained prediction"**.

| Part | Weight | Signal (each scaled 0–1) |
|---|---|---|
| Resident reports | 0.35 | Urgency-weighted reports in the cell, halved every 14 days, more for repeat reporters |
| Subsidence | 0.25 | InSAR velocity: zero inside the noise level, 0.5 at the noise threshold (−37.7 mm/yr here), full at twice it |
| Heat | 0.20 | LST anomaly, full at +8 °C |
| Active fire | 0.10 | Distance to the nearest FIRMS detection, zero beyond 1 km |
| Fire zone | 0.10 | Inside a known zone, or distance to one, zero beyond 1 km |

Missing layers, or cells a layer has no value for, are dropped and the remaining weights re-normalised. Each cell gets a breakdown such as "40% subsidence, 35% reports, 25% heat". The wording is always "higher risk of ground events; inspect first" — never a forecast that something will collapse.

When a cell scores 0.35 or more, at least one satellite layer contributes, and no team is on or planned for an open ticket there, the agent proposes a **pre-emptive inspection**. It goes to the approvals panel (at most 3 open at once, never auto-approved, not repeated within a day) and opens no ticket.

**Learning from real outcomes.** On a resolved ticket the officer can press **Confirm ground event** (collapse, new subsidence or fire outbreak). These are stored as labelled events. `npm run train:risk` builds a per-cell, per-week dataset (label = an event in that cell within the next 4 weeks), trains a plain-JavaScript logistic regression on the earlier 70% of weeks, and reports precision, recall and AUC on the later 30%. It writes `storage/risk-model.json` (`RISK_MODEL_PATH`). The app only switches to it once there are at least `MIN_RISK_LABELS` (default 50) confirmed events. The label then reads "Trained risk model (n events, AUC x.xx on later data)". Until then the panel says how many events are still needed. With today's data there are none, so the app uses the index.

## Optional keys

Copy `.env.example` to `.env` and fill in either key:

| Key | What it adds | Without it |
|---|---|---|
| `WISPR_API_KEY` | Resident speech is transcribed by the Wispr Flow API (16 kHz WAV, Jharia place names sent as `dictionary_context`) | Browser speech recognition |
| `GEMINI_API_KEY` | A second opinion on reports the offline parser isn't sure about, and better-written agent action plans | Rules + trained model only; plans from a template |
| `OFFICER_PIN` | Officer dashboard and officer API need this PIN | Dashboard is open |
| `DEMO_RESET` | `on` (default) shows a "Reset demo" button that restores the 20 sample reports; set `off` for real use | — |
| `LAYERS_DIR` | Where satellite layers are read from | `data/layers` |
| `MIN_RISK_LABELS` | Confirmed ground events needed before the trained risk model is used | 50 |
| `RISK_MODEL_PATH` | Where `npm run train:risk` writes the risk model | `storage/risk-model.json` |

`FIRMS_MAP_KEY`, `EARTHDATA_USERNAME` and `EARTHDATA_PASSWORD` are only read by the satellite scripts, never by the app.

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
npm test        # 79 tests: parsing, intents, priority, merging, alerts, the HTTP API end to end,
                # the agent's autonomy policy, timers, teams, check-ins, privacy, the learning loop,
                # satellite layers (grid lookup, missing ≠ zero, evidence text, priority boost),
                # risk re-weighting, the trained-model threshold and the time-based split
npm run test:satellite   # 10 pytest tests for the Python scripts (needs: pip install pytest)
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
lib/agent.js         the agent: triage, proposals, approvals, timers, check-ins
lib/policy.js        autonomy rules and the reason text
lib/checkin.js       check-in questions and answers, spoken agent messages (hi/bn/en)
lib/teams.js         nearest free field team
lib/grid.js          the 250 m analysis grid
lib/layers.js        loads and validates satellite layers, lookups by location
lib/evidence.js      satellite evidence per report, spoken lines, priority boost
lib/risk.js          risk index per cell, and the switch to a trained model
lib/riskmodel.js     dataset, time split, logistic regression, AUC
scripts/satellite/   Python scripts that build the satellite layers
scripts/train_risk.js trains the risk model from confirmed ground events
data/layers/         grid, satellite layers (real ones only), empty fire_zones
NASA_SATELLITE_DATA.md  what each satellite file is, its NASA source and dates
data/                localities, word lists, training sentences, seed reports, teams
public/              resident app (index.html), officer dashboard (officer.html),
                     "How it works" page with flowcharts (how.html)
scripts/train.js     trains lib/model.json
scripts/eval.js      scores the parser on held-out sentences
tests/               node:test suites; tests/fixtures/ holds clearly marked fake satellite data
```

## Known limits

- Locality coordinates are approximate and the list covers 20 areas. A real launch would use survey data from JRDA/BCCL.
- The model is trained on about 1,700 sentences, not real field reports. Collecting real reports and retraining is the next step.
- Browser speech recognition works best in Chrome, and it needs internet. With no network, residents type or record a voice note, and the app saves it for later.
- Santhali and Khortha voice notes are recorded and played back, not transcribed.
- The field teams are simulated. Nothing is dispatched to real crews, and a team counts as busy until its ticket is resolved.
- Check-ins and warnings reach a resident only while their ticket screen or the app is open. There are no SMS or push notifications yet.
- Check-in answers are understood with word lists ("badh", "waisa hi", "theek"). Unusual phrasing falls back to the buttons.
- A resident's tickets are remembered on their phone, so clearing browser data loses the link to their check-ins.
- "Retrain model" writes `lib/model.json` inside the container. A rebuild brings back the shipped model, although the corrections stay in the database and can be retrained again. With very few corrections, the fixed 30-sentence evaluation usually doesn't move.
- The agent's timers run inside the server process. A restart doesn't lose them, because due times are stored in SQLite, but nothing fires while the server is down.
- The Landsat heat, Sentinel-1 InSAR and FIRMS fire layers are real in this build. Fire zones need real georeferenced polygons; until then they show "not generated yet". The FIRMS layer is a one-week snapshot and the InSAR a three-month one — rerun the scripts to refresh them.
- The risk index weights are set by hand, not learned. They are a starting point for deciding where to look, not a measured probability.
- The risk model trains on layers as they are now, not as they were in each past week, because the layers are snapshots.
