/* 종합 기획 포인트 (MEJ 2026-12-04): 트렌드 박스(기사) · 컬러 트렌드(팬톤) · 시즌 피부 키워드를 묶어 기획 제안 3~4줄로.
   줄마다 근거(기후 통계 · 트렌드 기사 · 네이버 검색 · 팬톤)를 붙이고, 확정 데이터가 아니라 검토용 제안이라고 밝혀요.
   AI 없이 화면에 있는 자료로만 만들어서, 없는 자료의 줄은 빼요. */
import { esc } from "../utils/text.js";

const won = n => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}만` : Number(n).toLocaleString("ko-KR"));
const q = list => list.map(w => `'${w}'`).join("·");

/** season, kw(seasonKeywords 결과), color({ coy, sc }), article(트렌드 박스 첫 기사 { why }) → [{ tag, text }] */
export function planPoints(season, kw, color = {}, article = null) {
  const out = [];
  if (kw?.care?.length) {
    const concerns = (kw.concerns || []).slice(0, 3);
    out.push({ tag: "기후 통계", text: `${kw.care.slice(0, 2).join("·")} 중심 라인업${concerns.length ? ` — ${concerns.join("·")} 고민 대응` : ""}` });
  }
  if (kw?.trend?.length) {
    const top = kw.trend.slice(0, 2).map(t => t.word);
    out.push({ tag: "트렌드 기사", text: `기사에 자주 나온 ${q(top)}를 핵심 문구·상세페이지 메시지에 반영` });
  } else if (article?.why) {
    // 그 계절 기사가 없어 트렌드 박스가 최신 기사를 보여 줄 때: 그 기사의 시사점을 그대로 (다른 계절 기사일 수 있다고 태그로 밝혀요)
    out.push({ tag: "최신 기사", text: article.why });
  }
  if (kw?.search?.length) {
    const s = kw.search[0];
    out.push({ tag: "네이버 검색", text: `검색 수요가 큰 '${s.keyword}'(월 ${won(s.monthly)}회)를 제품명·상세페이지 키워드로 활용` });
  }
  const { coy, sc } = color;
  if (coy || sc?.colors?.length) {
    const sub = (sc?.colors || []).slice(0, coy ? 2 : 3).map(([n]) => n);
    // 영어 색 이름 뒤에 조사가 붙지 않게 '항목: 값' 모양으로 써요
    const parts = [coy && `포인트 컬러 ${coy.name}(올해의 색)`, sub.length && `보조 컬러 ${sub.join(", ")}(${season} 리포트)`].filter(Boolean);
    out.push({ tag: "팬톤", text: `패키지·팝업 컬러 검토 — ${parts.join(" · ")}` });
  }
  return out;
}

export function planPointsHtml(season, points) {
  if (!points.length) return "";
  return `<div class="plan-points"><h3 class="plan-points-h">💡 ${esc(season)} 종합 기획 포인트</h3>
    <ul>${points.map(p => `<li><span class="pp-tag">${esc(p.tag)}</span>${esc(p.text)}</li>`).join("")}</ul>
    <small class="pp-note">위 트렌드·컬러·키워드를 묶은 검토용 제안이에요 (판매 데이터로 확인된 결론 아님).</small></div>`;
}
