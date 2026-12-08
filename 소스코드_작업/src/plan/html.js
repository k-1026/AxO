/* 마이 기획실 기획안 HTML 저장: 지금 보고 있는 기획안을 파일 하나(.html)로 내려받아요.
   화면 스타일과 이미지를 파일 안에 함께 넣어서, 인터넷 없이 열어도·다른 사람에게 보내도 같은 모양으로 보여요.
   (마이 기획실 이미지 주소는 시간이 지나면 만료돼서, 주소 대신 이미지 자체를 넣어요) */

const escHtml = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** 저장할 HTML 문서 한 장을 만들어요. css·body 는 화면에서 가져온 값이에요. */
export function buildPlanHtmlDoc({ title, css, body }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
${css}
/* 저장한 파일 전용: 기획안만 가운데에 보여요 */
body.plan-file { background: #fff; margin: 0; padding: 32px 16px 48px; }
.plan-file .my-main { max-width: 920px; margin: 0 auto; }
.plan-file .my-print-meta { display: block; margin: 0 0 4px; font-size: .85rem; color: #777; }
</style>
</head>
<body class="plan-file">
<div class="my-main">
${body}
</div>
</body>
</html>
`;
}

/* 화면에 적용된 스타일 글을 모아요 (사이트 자체 스타일만 읽을 수 있고, 외부 글꼴 파일은 @import 주소로 남아요) */
function collectCss() {
  const out = [];
  for (const sheet of document.styleSheets) {
    try { out.push([...sheet.cssRules].map(r => r.cssText).join("\n")); }
    catch { if (sheet.href) out.push(`@import url("${sheet.href}");`); } // 다른 사이트 스타일(글꼴 등)은 주소로
  }
  return out.join("\n");
}

/* 이미지 주소 → 이미지 자체(data URL). 못 가져오면 원래 주소를 그대로 둬요 */
async function toDataUrl(src) {
  try {
    const res = await fetch(src, { mode: "cors" });
    if (!res.ok) return src;
    const blob = await res.blob();
    return await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = fail; r.readAsDataURL(blob); });
  } catch { return src; }
}

/* 저장 파일에서 빼는 것: 버튼·버전 선택·챗봇 안내 같은 화면 조작용 요소 */
const DROP = ".my-back, .my-notice, .my-tools, .my-regen, .my-empty button, .my-old, button, select, script";

/**
 * 지금 보는 기획안을 .html 파일로 내려받아요.
 * @param {HTMLElement} scope 기획안 화면(.my-main)
 * @param {string} fileName 확장자 없는 기본 파일 이름
 */
export async function savePlanHtml(scope, fileName) {
  if (scope.querySelector(".my-spin") && !window.confirm("아직 이미지를 만드는 중이에요. 지금 저장하면 이미지 칸이 비어 있어요. 그래도 저장할까요?")) return;
  const clone = scope.cloneNode(true);
  clone.querySelectorAll(DROP).forEach(el => el.remove());
  await Promise.all([...clone.querySelectorAll("img")].map(async img => {
    img.removeAttribute("loading");
    const src = img.getAttribute("src");
    if (src && !src.startsWith("data:")) img.setAttribute("src", await toDataUrl(new URL(src, location.href).href));
  }));
  const html = buildPlanHtmlDoc({ title: fileName, css: collectCss(), body: clone.innerHTML });
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${fileName}.html` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
