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

/** 문장을 뜻이 끊기는 자리(쉼표, ~고·~며·~서·~면·~지만·~는데 뒤)에서 나눠요. 화면에서 이 묶음 안에서는 줄을 바꾸지 않아요 */
export function splitPhrases(sentence) {
  const raw = String(sentence ?? "").trim().split(/(?<=,|(?:고|며|(?<!에)서|면|지만|는데|하여|위해))\s+/).filter(Boolean);
  // 너무 짧은 묶음(8자 미만)은 다음 묶음과 합쳐서, 한 줄에 한두 낱말만 남지 않게 해요
  const out = [];
  for (const ph of raw) {
    if (out.length && out[out.length - 1].length < 8) out[out.length - 1] += " " + ph;
    else out.push(ph);
  }
  return out;
}
