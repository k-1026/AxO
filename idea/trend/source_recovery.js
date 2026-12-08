#!/usr/bin/env node
/* 차단된 원문은 재요청하지 않는다. 공개 뉴스에서 대체 조사 단서를 찾되 원 지표를 채우지 않는다. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { saveSnapshot } = require('./append_snapshot');

const QUERIES = {
  'google-trends': '화장품 검색 트렌드',
  nedrug: 'site:mfds.go.kr 기능성화장품',
  'kosis-online': 'site:kostat.go.kr 온라인쇼핑 화장품',
  pinterest: 'site:newsroom.pinterest.com beauty trends',
  kotra: 'site:dream.kotra.or.kr 화장품',
  'oliveyoung-ranking': 'site:corp.oliveyoung.com 뷰티 트렌드',
  hwahae: '화해 뷰티 트렌드',
  cosme: 'cosme beauty trends',
  mckinsey: 'site:mckinsey.com beauty'
};
const EXPANDED = { 'kosis-online': '화장품 온라인쇼핑 통계청', pinterest: 'Pinterest Predicts beauty' };
function decode(s) {
  return s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}
function parseFeed(xml, { sourceId, now, maxAgeDays, background }) {
  if (!/<rss[\s>]/i.test(xml)) return [];
  const items = [], seen = new Set();
  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = name => decode((match[1].match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)) || [,''])[1]);
    const title = tag('title'), url = tag('link'), pub = Date.parse(tag('pubDate'));
    if (!title || !/^https?:\/\//i.test(url) || seen.has(url) || !Number.isFinite(pub)) continue;
    if (pub > now.getTime() || now - pub > maxAgeDays * 864e5) continue;
    seen.add(url);
    items.push({ id: 'fallback-' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 16),
      title, url, source: tag('source') || '출처 미확인', publishedAt: new Date(pub).toISOString(),
      collectedAt: now.toISOString(), via: 'public-news-fallback', replacementFor: sourceId,
      evidenceLevel: 'headline_only', kind: '업계 기사·제품 사례', tier: background ? 'background' : 'case', background: !!background,
      note: '공개 RSS의 제목·게시일만 확인. 원문 내용·수치·검색지수·판매순위 검증 전.' });
    if (items.length >= 10) break;
  }
  return items;
}
async function recoverSources({ sources, checks, now = new Date(), fetchImpl = fetch, maxAgeDays = 90 }) {
  const report = { collectedAt: now.toISOString(), mode: 'context_only',
    note: '차단 출처는 그대로 미확인. 대체 기사는 조사 단서이며 원 출처의 수치·순위를 대체하지 않음.', sources: [], items: [] };
  for (const source of sources) {
    const check = checks.find(c => c.id === source.id);
    if (!check || check.status !== 'unavailable') continue;
    const lookbackDays = source.tier === 'background' ? Math.max(maxAgeDays, 400) : maxAgeDays;
    const query = source.fallbackQuery || QUERIES[source.id] || `${source.name} beauty cosmetics`;
    const row = { id: source.id, name: source.name, originalUrl: source.url, originalStatus: 'unavailable',
      originalCheckedAt: check.attemptedAt || check.checkedAt || null, metricStatus: 'unverified', query, count: 0, lookbackDays };
    try {
      let items = [];
      const queries = [...new Set([query, EXPANDED[source.id] || `${source.name} 화장품`])];
      for (const candidate of queries) {
        const url = new URL('https://news.google.com/rss/search');
        const locale = source.id === 'pinterest' ? { hl: 'en-US', gl: 'US', ceid: 'US:en' } : { hl: 'ko', gl: 'KR', ceid: 'KR:ko' };
        for (const [k, v] of Object.entries({ q: `${candidate} when:${lookbackDays}d`, ...locale })) url.searchParams.set(k, v);
        const res = await fetchImpl(url.href, { signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        items = parseFeed(await res.text(), { sourceId: source.id, now, maxAgeDays: lookbackDays, background: source.tier === 'background' });
        row.query = candidate;
        if (items.length) break;
      }
      row.count = items.length;
      row.status = items.length ? 'context_available' : 'no_evidence';
      report.items.push(...items);
    } catch (e) {
      row.status = 'unavailable';
      // 응답 본문이나 인증정보는 기록하지 않는다.
      row.error = /^HTTP \d{3}$/.test(e.message) ? e.message : e.name;
    }
    report.sources.push(row);
  }
  return report;
}
async function main() {
  const sources = JSON.parse(fs.readFileSync(path.join(__dirname, 'sources.json'), 'utf8')).sources;
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'beauty_trends.json'), 'utf8'));
  const report = await recoverSources({ sources, checks: data.sourceChecks || [] });
  const args = process.argv.slice(2), outIndex = args.indexOf('--out');
  const output = outIndex >= 0 ? args[outIndex + 1] : path.join(__dirname, 'live', 'source_recovery.json');
  if (!output) throw new Error('--out 뒤에 저장 경로가 필요합니다.');
  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  saveSnapshot(path.resolve(output), report);
  for (const row of report.sources) console.log(`${row.name}: ${row.status} · 대체 기사 ${row.count}건 · 원 지표 미확인`);
  console.log(`저장: ${output}`);
  if (report.sources.length && !report.items.length) process.exitCode = 1;
}
module.exports = { recoverSources };
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
