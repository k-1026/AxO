/* 트렌드 기사가 하나도 없을 때 보여 줄 예비 문구 (MEJ 2026-12-04)
   손으로 쓴 '○○가 꾸준한 흐름' 같은 단정 대신, 사이트에 있는 계절 기후 통계(기상청·에어코리아 장기 평균)에서 바로 만들어요.
   - 무엇을 근거로 했는지(수치·기간)를 문장에 밝히고, 트렌드 기사·판매 자료가 아니라 '기획 가설'이라고 분명히 적어요.
   - 수치는 '작년' 값이 아니라 평년(1991~2020)·최근 5~10년 평균이라 '해마다 반복되는' 기후로 표현해요. */
import { statNote } from "../config/evidence-notes.js";

const josa = (word, withBatchim, without) => {
  const c = String(word).charCodeAt(String(word).length - 1) - 0xAC00;
  return c >= 0 && c <= 11171 && c % 28 ? withBatchim : without;
};

/** season: "겨울", seasons: SEASONS 데이터 → { head, line, source } | null */
export function climateHypothesis(season, seasons) {
  const issues = (seasons && seasons[season] && seasons[season].issues) || [];
  if (!issues.length) return null;
  const top = issues.slice(0, 2);
  const stats = top.map(([, stat]) => stat).join(" · ");
  const concerns = [...new Set(top.flatMap(([, , concern]) => String(concern).split(/\s*·\s*/)))].join(", ");
  const purposes = [...new Set(top.flatMap(([, , , p]) => p || []))].slice(0, 3).join(", ");
  const sources = [...new Set(top.flatMap(([, stat]) => statNote(stat).source.split(/\s*·\s*/)))].join(" · ");
  return {
    head: "📊 트렌드 기사 없음 · 기후 통계 기반 가설",
    line: `${season}${josa(season, "은", "는")} 장기 평균 기준 ${stats}로 해마다 ${concerns}${josa(concerns, "이", "가")} 반복되는 시즌. 이에 따라 ${purposes} 케어 수요를 기획 가설로 제시 (트렌드 기사·판매 자료 근거 아님).`,
    source: `근거: ${sources} (팀 자체 산출). 아직 ${season} 관련 기사도, 최신 업계 기사도 모이지 않아 기후 통계로 세운 가설을 보여 줘요. 기사가 모이면 기사로 바뀌어요.`
  };
}
