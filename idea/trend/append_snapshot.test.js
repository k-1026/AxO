const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('연속 갱신해도 앞선 수집본이 누적 이력에 남는다', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axo-history-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'latest.json'), historyFile = path.join(root, 'history.jsonl');
  const mod = path.join(__dirname, 'append_snapshot.js');
  assert.ok(fs.existsSync(mod), '최신본 갱신 전에 누적 저장하는 기능이 있어야 함');
  const { saveSnapshot } = require(mod);
  fs.writeFileSync(file, JSON.stringify({ items: ['기존 자료'] }));
  saveSnapshot(file, { items: ['첫 수집'] }, { historyFile });
  saveSnapshot(file, { items: ['둘째 수집'] }, { historyFile });
  const rows = fs.readFileSync(historyFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(x => x.data.items), [['기존 자료'], ['첫 수집'], ['둘째 수집']]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).items, ['둘째 수집']);
});

test('이력 저장에 실패하면 최신본을 덮어쓰지 않는다', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axo-history-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'latest.json');
  const mod = path.join(__dirname, 'append_snapshot.js');
  assert.ok(fs.existsSync(mod), '누적 저장 기능이 있어야 함');
  const { saveSnapshot } = require(mod);
  fs.writeFileSync(file, JSON.stringify({ items: ['기존 자료'] }));
  assert.throws(() => saveSnapshot(file, { items: ['새 자료'] }, { historyFile: root }));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).items, ['기존 자료']);
});
