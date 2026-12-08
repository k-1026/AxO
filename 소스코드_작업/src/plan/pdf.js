/* 마이 기획실 기획안 PDF 저장: 브라우저 인쇄 창의 'PDF로 저장'을 써요.
   글자가 그대로 글자로 저장돼서(검색·복사 가능) 한글 글꼴이 깨지지 않고, 이미지도 화면 그대로 들어가요.
   인쇄용 모양은 src/plan/plan.css 의 @media print 에 있어요. */

/** PDF 기본 파일 이름 (브라우저가 문서 제목을 파일 이름으로 써요). 파일 이름에 못 쓰는 글자는 빼요. */
export function pdfFileName({ season, herb, purpose, conceptName, versionNo, date = new Date() }) {
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  const parts = ["HerbHub 기획안", [season, herb, purpose].filter(Boolean).join("·"), conceptName, versionNo ? `v${versionNo}` : "", ymd];
  return parts.map(s => String(s ?? "").replace(/[\\/:*?"<>|\n\r\t]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean).join("_").slice(0, 120);
}

/* 화면 아래쪽 이미지는 늦게 불러오게(lazy) 되어 있어서, 인쇄 전에 모두 불러온 뒤에 인쇄 창을 열어요. */
async function loadAllImages(scope) {
  const imgs = [...scope.querySelectorAll("img")];
  imgs.forEach(img => { img.loading = "eager"; });
  await Promise.all(imgs.map(img => (img.complete ? null : new Promise(done => {
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
    setTimeout(done, 8000); // 너무 오래 걸리는 이미지는 기다리지 않아요
  }))));
}

/**
 * 지금 보고 있는 기획안을 PDF로 저장해요 (인쇄 창 → 대상: PDF로 저장).
 * @param {HTMLElement} scope 기획안 화면(.my-main)
 * @param {string} fileName 기본 파일 이름
 */
export async function savePlanPdf(scope, fileName) {
  // 이미지를 만드는 중이면 빈 칸으로 저장되니 먼저 물어봐요
  if (scope.querySelector(".my-spin") && !window.confirm("아직 이미지를 만드는 중이에요. 지금 저장하면 이미지 칸이 비어 있어요. 그래도 저장할까요?")) return;
  await loadAllImages(scope);
  const title = document.title;
  document.title = fileName;
  // 접힌 [근거 보기]도 PDF에는 펼쳐서 넣고, 인쇄가 끝나면 원래대로 접어요
  const closed = [...scope.querySelectorAll("details:not([open])")];
  closed.forEach(d => { d.open = true; });
  window.addEventListener("afterprint", () => { document.title = title; closed.forEach(d => { d.open = false; }); }, { once: true });
  window.print();
}
