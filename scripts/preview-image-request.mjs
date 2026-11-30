/* 이미지 AI 요청 미리보기 (키·네트워크 없이 확인용)
   실제 /api/plan-image 코드와 실제 Gemini 요청 조립 코드를 그대로 돌리되, 네트워크(fetch)만 가로채서
   "이미지 모델에 무엇이 어떤 순서로 들어가는지"(사진 파일 + 사진마다 붙는 설명 + 지시문)를 HTML 한 장으로 보여 줘요.
   사용: npm run preview:image [-- 출력파일.html]   (기본: preview/image-request.html, git에 올라가지 않아요) */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as fallback from "../src/data/fallback.js";
import { withDeps } from "../server/http.js";
import { editImage } from "../server/llm/gemini.js";
import planImage from "../server/routes/plan-image.js";
import { pickCandidate } from "../server/agents/research.js";
import { assemblePlan } from "../server/agents/writer.js";
import { assembleDesigns, imagesToRefresh } from "../server/agents/designer.js";

const out = process.argv[2] || "preview/image-request.html";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/* 예시 기획안 (글은 AI가 쓰는 자리라 여기서는 예시 문장을 넣어요) */
function exampleContent({ season, herb, purpose, plan, designs }) {
  const cand = pickCandidate(fallback, { season, herb, purpose }, Date.now());
  const products = cand.l.lineup.map(x => ({ name: x[1], role: "라인 구성" }));
  return {
    season, herb, purpose, candidate: {}, palette: null,
    plan: assemblePlan({ ...plan, key_claims: plan.key_claims, product_roles: products, cautions: [] }, cand, []),
    designs: assembleDesigns({ designs }).designs
  };
}

const A = exampleContent({
  season: "여름", herb: "어성초", purpose: "모공·피지",
  plan: { concept_name: "어성초 숲 산뜻 토너", concept: "번들거리는 여름 피부를 가볍게 정돈하는 산뜻한 데일리 라인", target: "20대 지성 피부 대학생", key_claims: ["산지가 확인된 어성초", "가볍게 마무리", "수시로 쓰기 좋은 구성"] },
  designs: [
    { title: "숲 그늘 패키징", description: "어성초 잎의 초록과 한지 질감 단상자, 얇은 삼베 보자기로 산뜻함 강조", image_prompt: "Green toner bottle and cleanser tube with matching hanji-textured cartons, a light hemp bojagi wrap, soft daylight." },
    { title: "약전골목 그늘 쉼터 팝업", description: "약장 서랍을 초록 유리로 재해석한 진열대와 제형 체험 테이블 구성", image_prompt: "Pop-up on Daegu Yangnyeongsi street, green-glass medicine-drawer shelves, a cool texture-testing bar." }
  ]
});
const B = exampleContent({
  season: "가을", herb: "당귀", purpose: "영양",
  plan: { concept_name: "당귀 온기 리치 라인", concept: "건조해지는 가을 피부에 깊은 영양감을 주는 리치 루틴", target: "30대 건성 피부 직장인", key_claims: ["당귀 원료 산지 확인", "촉촉함이 오래가는 사용감", "저녁 루틴용 구성"] },
  designs: [
    { title: "당귀 뿌리 패키징", description: "당귀 뿌리 갈색 서랍형 상자와 크림색 용기, 무명 끈으로 온기 강조", image_prompt: "Brown drawer-style cartons with cream containers, cotton string tie, warm autumn light." },
    { title: "약장 서재 팝업", description: "짙은 원목 약장 벽과 따뜻한 조명, 리치 크림 제형 체험 테이블 구성", image_prompt: "Dark-wood medicine-cabinet wall on Daegu Yangnyeongsi street, warm lamps, rich-cream testing table." }
  ]
});
/* 챗봇 수정 예: B의 타깃을 바꿈 → 새 버전(v2) */
const B2 = { ...B, plan: { ...B.plan, target: "40대 남성 직장인", concept: "퇴근 후 3분, 건조한 피부를 채우는 간단 루틴" } };
const regenB2 = imagesToRefresh(B, { plan: B2.plan });

/* 가짜 저장소: 그 기획안 한 버전만 돌려줘요 */
function fakeStore(content) {
  return {
    userClient: () => ({}), getUser: async () => ({ id: "demo-user" }), getPlan: async id => ({ id }),
    getVersion: async () => ({ id: "v", version_no: 1, content, images: [] }),
    claimImage: async () => "claim", releaseClaim: async () => {},
    saveImage: async (_c, _u, p, _v, idx) => `${p}/${idx}.png`, signedUrls: async (_c, ps) => Object.fromEntries(ps.map(p => [p, p]))
  };
}

/* 실제 Gemini 요청 몸통을 가로채요 */
let captured = null;
globalThis.fetch = async (url, init) => {
  captured = { url, body: JSON.parse(init.body) };
  const png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: png1x1 } }] } }] }), { status: 200 });
};

async function run(planId, content, idx) {
  const deps = withDeps({ store: fakeStore(content), loadData: async () => fallback, editImage: req => editImage(req, { apiKey: "dry-run", model: "dry-run" }) });
  captured = null;
  await planImage({ plan_id: planId, idx }, { token: "dry-run", deps });
  return captured.body.contents[0].parts;
}

function partsHtml(parts) {
  let n = 0;
  return parts.map(p => {
    if (p.inlineData) {
      n++;
      return `<div class="img"><span class="no">사진 ${n}</span><img src="data:${p.inlineData.mimeType};base64,${p.inlineData.data}" alt=""><small>${esc(p.inlineData.mimeType)} · ${Math.round(p.inlineData.data.length * 0.75 / 1024)}KB</small></div>`;
    }
    const keep = p.text.startsWith("[OUR PRODUCT"), style = p.text.startsWith("[STYLE REFERENCE");
    return keep || style
      ? `<div class="label ${keep ? "keep" : "style"}">${keep ? "유지할 대상" : "연출 참고"}<br><span>${esc(p.text)}</span></div>`
      : `<pre class="prompt">${esc(p.text)}</pre>`;
  }).join("");
}

const cases = [
  ["기획안 A (여름·어성초) — 0 제품 패키징", "plan-a", A, 0],
  ["기획안 A (여름·어성초) — 1 오프라인 팝업", "plan-a", A, 1],
  ["기획안 B (가을·당귀) — 1 오프라인 팝업 (A와 다른 레퍼런스 묶음)", "plan-b", B, 1],
  [`기획안 B v2 — 챗봇으로 타깃 변경 → 다시 만들 이미지: [${regenB2.join(", ")}] · 1 오프라인 팝업`, "plan-b", B2, 1]
];
const sections = [];
for (const [title, id, content, idx] of cases) {
  const parts = await run(id, content, idx);
  const imgs = parts.filter(p => p.inlineData).length;
  sections.push(`<section><h2>${esc(title)}</h2><p class="meta">이미지 모델에 보내는 요청: 사진 ${imgs}장 + 설명 글, 순서 그대로</p><div class="parts">${partsHtml(parts)}</div></section>`);
}

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>이미지 요청 미리보기</title>
<style>
body{font-family:system-ui,-apple-system,"Noto Sans KR",sans-serif;margin:24px;background:#f6f3ee;color:#222}
h1{font-size:20px;margin:0 0 4px} h2{font-size:16px;margin:0 0 4px} .meta{margin:0 0 12px;color:#666;font-size:13px}
section{background:#fff;border-radius:12px;padding:16px;margin:16px 0;box-shadow:0 1px 3px #0001}
.parts{display:flex;flex-wrap:wrap;gap:10px;align-items:stretch}
.img{width:150px;display:flex;flex-direction:column;gap:4px;font-size:11px;color:#777}
.img img{width:150px;height:150px;object-fit:contain;background:#eee;border-radius:6px}
.no{font-weight:700;color:#333}
.label{width:180px;font-size:12px;font-weight:700;border-radius:8px;padding:8px}
.label span{font-weight:400;font-size:11px;display:block;margin-top:4px}
.keep{background:#e5f3e8;color:#1c6b31} .style{background:#fdf0dc;color:#8a5a12}
.prompt{flex-basis:100%;white-space:pre-wrap;font-size:12px;background:#f3f1ec;border-radius:8px;padding:12px;margin:6px 0 0}
</style></head><body>
<h1>이미지 AI 요청 미리보기 (키 없이 실제 요청 몸통을 가로챈 결과)</h1>
<p class="meta">초록 = 우리 제품 샘플(유지할 대상) · 주황 = 다른 브랜드 레퍼런스(연출 참고, 로고·글자 흐림 처리) · 회색 = 지시문</p>
${sections.join("\n")}
</body></html>`;
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, html);
console.log(`저장했어요: ${out}`);
for (const [title, id, content, idx] of cases) console.log("-", title);
