const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

test('officer corrections from the database and corrections.csv are used by training', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-learn-'));
  const seedDb = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `
    const db = require(${JSON.stringify(path.join(ROOT, 'lib', 'db.js'))});
    db.addCorrection({ transcript: 'kuein se seeti jaisi awaaz aur ajeeb hawa', old_labels: [], labels: ['gas'] });
    db.addCorrection({ transcript: 'chhat ka plaster gir raha', old_labels: ['crack'], labels: [] });
  `], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.strictEqual(seedDb.status, 0, seedDb.stderr);
  fs.writeFileSync(path.join(dir, 'corrections.csv'), 'text|labels\nnaali ke paas zameen andar baith rahi|subsidence\n');

  const out = path.join(dir, 'model.json');
  const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts', 'train.js')], {
    env: { ...process.env, DATA_DIR: dir, MODEL_PATH: out }, encoding: 'utf8'
  });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.match(run.stdout, /officer corrections used: 3/);
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib', 'model.json'), 'utf8'));
  const trained = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(trained.corrections, 3);
  assert.strictEqual(trained.trainedOn, shipped.trainedOn + 3 * 3, 'each correction is counted three times');
});
