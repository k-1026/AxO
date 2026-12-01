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
