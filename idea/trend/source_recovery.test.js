const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const modulePath = path.join(__dirname, 'source_recovery.js');
const now = new Date('2026-11-18T01:00:00Z');
const sources = [{ id: 'blocked', name: '차단된 통계', url: 'https://blocked.example/', type: '검색 관심', tier: 'signal' }];
const checks = [{ id: 'blocked', status: 'unavailable', http: 429 }];
const feed = `<rss><channel><item><title><![CDATA[화장품 신제품 &amp; 원료]]></title><link>https://news.google.com/rss/articles/sample</link><pubDate>Tue, 17 Nov 2026 00:00:00 GMT</pubDate><source url="https://publisher.example">공식 발표</source></item></channel></rss>`;
function api() { assert.ok(fs.existsSync(modulePath), '차단 출처 대체 수집 기능이 있어야 함'); return require(modulePath); }

test('차단 출처는 건드리지 않고 대체 기사를 수집하되 검색지수로 승격하지 않는다', async () => {
  const { recoverSources } = api();
  const requested = [];
  const result = await recoverSources({ sources, checks, now, fetchImpl: async url => {
    requested.push(new URL(url).hostname); return new Response(feed);
  } });
  assert.deepEqual(requested, ['news.google.com']);
  assert.equal(result.sources[0].status, 'context_available');
  assert.equal(result.sources[0].originalStatus, 'unavailable');
  assert.equal(result.sources[0].metricStatus, 'unverified');
  assert.equal(result.items[0].title, '화장품 신제품 & 원료');
  assert.equal(result.items[0].via, 'public-news-fallback');
  assert.equal(result.items[0].evidenceLevel, 'headline_only');
  assert.equal(result.items[0].tier, 'case');
  assert.equal(result.items[0].score, undefined);
  assert.equal(result.items[0].replacementFor, 'blocked');
});

test('열리는 출처와 등록되지 않은 출처는 대체 수집하지 않는다', async () => {
  const result = await api().recoverSources({ sources, checks: [{ id: 'blocked', status: 'checked' }, { id: 'unknown', status: 'unavailable' }], now,
    fetchImpl: async () => { assert.fail('대체 수집 대상 없음'); } });
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.sources, []);
});

test('RSS가 아닌 로그인 페이지와 빈 피드는 수집 성공으로 표시하지 않는다', async () => {
  for (const body of ['<html>Sign in</html>', '<rss><channel></channel></rss>']) {
    const result = await api().recoverSources({ sources, checks, now, fetchImpl: async () => new Response(body) });
    assert.equal(result.sources[0].status, 'no_evidence');
    assert.equal(result.items.length, 0);
  }
});

test('오래된 기사·미래 기사·위험한 주소·중복 기사를 제거한다', async () => {
  const extras = [
    '<item><title>old</title><link>https://example.com/old</link><pubDate>2020-01-01</pubDate></item>',
    '<item><title>future</title><link>https://example.com/future</link><pubDate>2027-01-01</pubDate></item>',
    '<item><title>unsafe</title><link>javascript:alert(1)</link><pubDate>2026-11-17</pubDate></item>'
  ].join('');
  const body = feed.replace('</channel>', feed.match(/<item>[\s\S]*?<\/item>/)[0] + extras + '</channel>');
  const result = await api().recoverSources({ sources, checks, now, fetchImpl: async () => new Response(body) });
  assert.equal(result.items.length, 1);
  assert.equal(result.sources[0].count, 1);
});

test('대체 수집도 차단되면 실패 이유를 남기고 지어낸 결과를 반환하지 않는다', async () => {
  const result = await api().recoverSources({ sources, checks, now, fetchImpl: async () => new Response('', { status: 429 }) });
  assert.equal(result.sources[0].status, 'unavailable');
  assert.equal(result.sources[0].error, 'HTTP 429');
  assert.deepEqual(result.items, []);
});

test('사이트 한정 검색이 비면 넓은 검색으로 대체 기사를 찾는다', async () => {
  let n = 0;
  const result = await api().recoverSources({ sources, checks, now, fetchImpl: async () =>
    new Response(++n === 1 ? '<rss><channel></channel></rss>' : feed) });
  assert.equal(result.sources[0].status, 'context_available');
  assert.equal(result.items.length, 1);
});

test('연간 배경 보고서는 배경으로만 표시하고 최근 신호로 승격하지 않는다', async () => {
  const annual = feed.replace('Tue, 17 Nov 2026 00:00:00 GMT', 'Thu, 15 Jan 2026 00:00:00 GMT');
  const result = await api().recoverSources({ sources: [{ ...sources[0], tier: 'background' }], checks, now,
    fetchImpl: async () => new Response(annual) });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].tier, 'background');
  assert.equal(result.items[0].background, true);
  assert.equal(result.sources[0].lookbackDays, 400);
});
