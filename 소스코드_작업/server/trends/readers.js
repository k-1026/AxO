/* 출처별 읽기 (네트워크 없이 테스트할 수 있게 글만 받아 해석해요).
   - oliveyoung: 올리브영 뉴스룸 보도자료 목록 → 기사
   - hwahae: 화해 랭킹 페이지의 공개 데이터(__NEXT_DATA__) → 급상승 랭킹 상위 제품을 묶은 기사 1건
   - page: 보고서 페이지 → 제목·설명·소제목·본문 일부 (AI 요약용 글) */
import { cleanText } from "./collect.js";

const decode = s => cleanText(String(s || "").replace(/&lsquo;|&rsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, "\"").replace(/&hellip;/g, "…").replace(/&middot;/g, "·"));
const ymd = s => (/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(s || "") || []).slice(1).map((x, i) => (i ? x.padStart(2, "0") : x)).join("-");

/** 올리브영 뉴스룸 보도자료 목록 → [{ title, link, publishedAt, summary }] */
export function parseOliveyoungPress(html, base = "https://corp.oliveyoung.com") {
  const out = [];
  for (const m of String(html || "").matchAll(/<li class="item_post">([\s\S]*?)<\/li>/g)) {
    const b = m[1];
    const href = /<a href="([^"]+)"/.exec(b)?.[1];
    const title = decode(/<strong class="title_post">([\s\S]*?)<\/strong>/.exec(b)?.[1]);
    const date = ymd(/<span class="date_post">([^<]+)<\/span>/.exec(b)?.[1]);
    const summary = decode(/<p class="text_post_excerpt">([\s\S]*?)<\/p>/.exec(b)?.[1]).slice(0, 300);
    if (href && title) out.push({ title, link: new URL(href, base).href, publishedAt: date, summary });
  }
  return out;
}

/** 화해 랭킹 페이지 → 급상승 랭킹 상위 제품을 묶은 기사 1건 (없으면 null) */
export function parseHwahaeRanking(html, url = "https://www.hwahae.co.kr/rankings", top = 15) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || ""));
  if (!m) return null;
  let d;
  try { d = JSON.parse(m[1]); } catch { return null; }
  const rp = d?.props?.pageProps?.rankingProducts?.data;
  const details = Array.isArray(rp?.details) ? rp.details : [];
  const items = details.slice(0, top).map((x, i) => {
    const name = cleanText(x?.goods?.name || x?.product?.name || "");
    const brand = cleanText(x?.brand?.name || "");
    return name ? `${x?.rank ?? i + 1}위 ${brand ? `${brand} ` : ""}${name}` : null;
  }).filter(Boolean);
  if (!items.length) return null;
  const date = ymd(rp?.meta?.last_updated_at || "") || "";
  return { title: `화해 급상승 랭킹 상위 ${items.length}개 (${date})`, link: url, publishedAt: date, summary: items.join(" / ").slice(0, 900) };
}

/** 보고서 페이지 → AI 요약에 넘길 글 (제목·설명·소제목·본문 일부) */
export function pageText(html, max = 6000) {
  const h = String(html || "").replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1]);
  const desc = decode(/<meta[^>]+(?:name|property)="(?:description|og:description)"[^>]+content="([^"]*)"/i.exec(h)?.[1]);
  const heads = [...h.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map(x => decode(x[1])).filter(t => t.length > 5 && t.length < 160);
  const paras = [...h.matchAll(/<(?:p|li)[^>]*>([\s\S]*?)<\/(?:p|li)>/gi)].map(x => decode(x[1])).filter(t => t.length > 40);
  // 화면을 스크립트로 그리는 페이지(예: Pinterest)는 본문이 비어 있어서, 페이지에 실린 데이터의 제목·설명 글을 대신 읽어요
  if (paras.join(" ").length < 300) {
    const raw = String(html || "");
    const fromData = [...raw.matchAll(/"(?:title|heading|headline|description|body|subtitle)"\s*:\s*"((?:[^"\\]|\\.){20,300})"/g)]
      .map(x => decode(x[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, c) => String.fromCharCode(parseInt(c, 16))).replace(/\\[nrt"]/g, " ")))
      .filter(t => !/media|og:image|responsive|wordmark|\(\d+:\d+\)/i.test(t));
    paras.push(...new Set(fromData));
  }
  const text = [title && `제목: ${title}`, desc && `설명: ${desc}`, heads.length && `소제목: ${[...new Set(heads)].slice(0, 30).join(" / ")}`, paras.length && `본문: ${[...new Set(paras)].join(" ")}`].filter(Boolean).join("\n");
  return { title, text: text.slice(0, max) };
}
