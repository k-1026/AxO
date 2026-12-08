export const eulReul = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return c >= 0 && c <= 11171 && c % 28 ? "을" : "를"; };
export const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return c >= 0 && c <= 11171 && c % 28 ? a : b; };
export const dots = n => "●".repeat(n) + "○".repeat(5 - n);
export const chips = arr => arr.map(t => `<span class="kwc">${esc(t)}</span>`).join("");
export const stars = n => "★".repeat(n);
export const won = n => n.toLocaleString("ko-KR") + "원";
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const scoreText = r => (r.lo === r.hi ? `${r.lo}` : `${r.lo}~${r.hi}`) + "점";

/** 여러 문장이 이어진 글을 문장 단위로 나눠요. 마침표 뒤 띄어쓰기에서만 나누고, 10.9°C 같은 숫자는 나누지 않아요 */
export function splitSentences(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim()
    .split(/(?<=[.!?。])\s+(?=[^\d\s])/)
    .map(x => x.trim()).filter(Boolean);
}

/** 문장을 뜻 묶음으로 나눠요. 화면에서는 한 줄을 끝까지 채우되, 줄이 넘어갈 때는 이 묶음 사이에서만 넘어가요.
    묶음이 끝나는 자리: 쉼표, ~과·~와(그리고), ~에서·~에·~로, ~하여·~해, ~고·~며·~면·~서, ~지만·~는데 */
export function splitPhrases(sentence) {
  return String(sentence ?? "").trim()
    .split(/(?<=,|(?:[가-힣](?:과|와)|에서|에게|[가-힣]에|으로|[가-힣]로|하여|고|며|면|서|지만|는데))\s+/)
    .filter(Boolean);
}

/* ════════ 문장 줄 나누기 (MEJ 2026-12-01) ════════
   한 문장을 '버전' 칸 앞까지의 폭 안에서, 뜻이 끊기는 자리에서만, 줄 길이가 고르게 나눠요. */
const STRONG = /(,|[가-힣](?:과|와)|에서|에게|[가-힣]에|으로|[가-힣]로|하여|고|며|면|서|지만|는데)$/;
const WEAK = /[가-힣](?:을|를|은|는|이|가|의|도)$/;
/** 낱말마다 그 뒤에서 줄을 바꿔도 되는 정도: 2 = 뜻이 끝나는 자리, 1 = 괜찮은 자리, 0 = 피해요 */
export function breakStrength(word) { return STRONG.test(word) ? 2 : WEAK.test(word) ? 1 : 0; }

/**
 * widths: 낱말 폭, space: 띄어쓰기 폭, strengths: 낱말 뒤 줄바꿈 정도, max: 한 줄 최대 폭
 * → 줄이 끝나는 낱말 번호 목록. 줄 수를 가장 적게, 그다음 줄 길이를 고르게(위 줄이 아래 줄보다 짧지 않게), 뜻이 끝나는 자리를 우선으로 골라요.
 */
export function balanceBreaks(widths, space, strengths, max) {
  const n = widths.length;
  if (!n) return [];
  const lineW = (i, j) => { let w = 0; for (let k = i; k <= j; k++) w += widths[k]; return w + space * (j - i); };
  const total = lineW(0, n - 1);
  if (total <= max) return [n - 1];
  // best[i] = 낱말 i부터 끝까지 나눈 가장 좋은 결과 { lines, cost, breaks, firstW }
  const best = new Array(n + 1);
  best[n] = { lines: 0, cost: 0, breaks: [], firstW: Infinity };
  for (let i = n - 1; i >= 0; i--) {
    let pick = null;
    for (let j = i; j < n; j++) {
      const w = lineW(i, j);
      if (w > max && j > i) break;
      const rest = best[j + 1];
      if (!rest) continue;
      const last = j === n - 1;
      if (!last && strengths[j] === 0 && w <= max) { /* 뜻 중간에서는 되도록 안 끊어요 */ }
      const bp = last ? 0 : strengths[j] === 2 ? 0 : strengths[j] === 1 ? 0.15 : 0.6;
      const slack = (max - w) / max;
      const grow = rest.lines && rest.firstW > w ? ((rest.firstW - w) / max) * 2 : 0; // 아래 줄이 더 길면 벌점
      const cost = rest.cost + (last ? slack * slack * 0.3 : slack * slack) + bp + grow * grow;
      const cand = { lines: rest.lines + 1, cost, breaks: [j, ...rest.breaks], firstW: w };
      if (!pick || cand.lines < pick.lines || (cand.lines === pick.lines && cand.cost < pick.cost)) pick = cand;
    }
    best[i] = pick;
  }
  return best[0].breaks;
}

/** 콘셉트·타깃 글을 점 목록 항목으로 나눠요: 문장마다, 그리고 쉼표로 이어진 덩어리마다 한 항목. 끝 마침표는 빼요.
    '토너, 세럼, 크림'처럼 짧은 나열(쉼표 앞이 3낱말 미만)은 나누지 않아요. */
export function splitPoints(text) {
  const out = [];
  for (const sent of splitSentences(text)) {
    let buf = "";
    for (const part of sent.split(/,\s*/)) {
      buf = buf ? `${buf}, ${part}` : part;
      if (buf.trim().split(/\s+/).length >= 3) { out.push(buf); buf = ""; }
    }
    if (buf) out.length ? (out[out.length - 1] += `, ${buf}`) : out.push(buf);
  }
  return out.map(x => x.trim().replace(/[.。]+$/, "")).filter(Boolean);
}
