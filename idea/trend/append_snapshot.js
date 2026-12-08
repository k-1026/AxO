/* 수집본은 JSONL에 먼저 누적하고 최신 조회용 JSON을 갱신한다. 서버 실행 여부와 무관하게 보존한다. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function saveSnapshot(file, data, { historyFile = path.join(__dirname, 'history', path.basename(file, path.extname(file)) + '.jsonl') } = {}) {
  const json = JSON.stringify(data, null, 2) + '\n';
  if (data === undefined) throw new Error('저장할 수집본이 없습니다.');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(historyFile), { recursive: true });
  const lock = file + '.lock', tmp = file + '.' + crypto.randomUUID() + '.tmp';
  const lockFd = fs.openSync(lock, 'wx');
  let historyFd;
  try {
    const records = [];
    if ((!fs.existsSync(historyFile) || fs.statSync(historyFile).size === 0) && fs.existsSync(file)) {
      records.push({ savedAt: fs.statSync(file).mtime.toISOString(), bootstrap: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) });
    }
    records.push({ savedAt: new Date().toISOString(), data });
    historyFd = fs.openSync(historyFile, 'a');
    fs.writeSync(historyFd, records.map(row => JSON.stringify(row)).join('\n') + '\n');
    fs.fsyncSync(historyFd);
    fs.closeSync(historyFd); historyFd = undefined;
    fs.writeFileSync(tmp, json, { flag: 'wx' });
    fs.renameSync(tmp, file);
    return { historyFile, recordsAdded: records.length };
  } finally {
    if (historyFd !== undefined) fs.closeSync(historyFd);
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    fs.closeSync(lockFd); fs.unlinkSync(lock);
  }
}
module.exports = { saveSnapshot };
if (require.main === module) {
  const [target, input] = process.argv.slice(2);
  if (!target || !input) { console.error('사용: node idea/trend/append_snapshot.js <최신 JSON 경로> <새 수집본 JSON 경로>'); process.exitCode = 1; }
  else console.log(JSON.stringify(saveSnapshot(path.resolve(target), JSON.parse(fs.readFileSync(input, 'utf8')))));
}
