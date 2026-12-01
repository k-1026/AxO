/* POST /api/plan-image: {plan_id, version_no?, idx, regenerate?} → 이미지 idx(지금 형식: 0 제품 패키징·1 오프라인 팝업, 예전 형식: 0~2)를 만들어 저장하고 {idx, url}을 돌려줘요.
   regenerate 는 최신 버전에서만 되고, 아닐 때는 비어 있는 idx만 채워요(이미 있으면 그대로 돌려줘서 두 번 만들지 않아요). */
import { HttpError } from "../http.js";
import { pickCandidate, applySelection, keepSavedProducts, InvalidCandidateError, InvalidSelectionError } from "../agents/research.js";
import { buildImagePrompt, sampleFilesFor, imagePromptAt, imageSlotsOf, styleRefsFor, productRefLabel, styleRefLabel } from "../agents/designer.js";
import { latestPalette } from "../data.js";
import { canRegenImage } from "../limits.js";

const isText = v => typeof v === "string" && v.trim() !== "";

export default async function planImage(body, { token, deps }) {
  if (!token) throw new HttpError(401, "로그인이 필요해요.");
  const { store } = deps;
  const client = store.userClient(token);
  const user = await store.getUser(client);
  if (!user) throw new HttpError(401, "로그인이 필요해요. 다시 로그인해 주세요.");

  const { plan_id, version_no, idx } = body ?? {};
  const regenerate = body?.regenerate === true;
  if (!isText(plan_id) || !Number.isInteger(idx) || idx < 0 || idx > 2) throw new HttpError(400, "기획안과 이미지 번호를 확인해 주세요.");
  if (version_no != null && !Number.isInteger(version_no)) throw new HttpError(400, "버전 번호를 확인해 주세요.");

  const plan = await store.getPlan(client, plan_id);
  if (!plan) throw new HttpError(404, "기획안을 찾지 못했어요.");

  const latest = await store.getVersion(client, plan_id);
  const version = version_no == null || version_no === latest?.version_no ? latest : await store.getVersion(client, plan_id, version_no);
  if (!version) throw new HttpError(404, "기획안 버전을 찾지 못했어요.");
  if (regenerate && version.version_no !== latest.version_no) {
    throw new HttpError(409, "최신 버전이 아니에요. 최신 버전을 불러온 뒤 다시 만들어 주세요.");
  }

  const urlOf = async p => (await store.signedUrls(client, [p]))[p];
  const existing = (version.images ?? []).find(i => i.idx === idx);
  if (existing && !regenerate) return { idx, url: await urlOf(existing.path) };

  const content = version.content ?? {};
  const imagePrompt = imageSlotsOf(content).includes(idx) ? imagePromptAt(content, idx) : "";
  if (!imagePrompt) throw new HttpError(404, "그 번호의 이미지 설명이 없어요.");
  const kind = Array.isArray(content.designs) && content.designs.length ? content.designs[idx]?.kind : undefined;
  // 팝업 외관은 같은 기획안의 패키징과 이어지게, 패키징 설명을 함께 넘겨요.
  const packaging = kind === "오프라인 팝업 디자인" ? content.designs.find(d => d?.kind === "제품 패키징")?.description : undefined;

  if (regenerate) {
    const ents = await store.entitlements(client);
    const ok = canRegenImage(plan.image_regens, ents);
    if (!ok.ok) throw new HttpError(402, ok.reason);
    const n = await store.bumpImageRegens(client, plan_id);
    // 동시에 눌러 한도를 넘었다면 만들지 않아요.
    const over = canRegenImage(n - 1, ents);
    if (!over.ok) throw new HttpError(402, over.reason);
  }

  let cand;
  const data = await deps.loadData(client);
  try {
    cand = applySelection(pickCandidate(data, { season: content.season, herb: content.herb, purpose: content.purpose }, deps.now?.() ?? Date.now()), content.candidate?.selected);
    // 기획안 수정으로 제품을 더하거나 뺐을 수 있어서, 저장된 제품 목록대로 샘플 사진을 골라요.
    cand = keepSavedProducts(cand, content.plan?.products);
  } catch (e) {
    if (e instanceof InvalidCandidateError || e instanceof InvalidSelectionError) throw new HttpError(404, "기획안의 후보 정보를 찾지 못했어요.");
    throw e;
  }
  const palette = content.palette ?? latestPalette(data, content.season);
  // 실제 사진 파일을 이미지 AI의 참고 이미지로 넘겨요: 우리 제품 샘플(유지할 대상) 먼저, 그다음 다른 브랜드 레퍼런스(연출 참고).
  const names = sampleFilesFor(cand);
  const products = await Promise.all(names.map(async name => ({ name, label: productRefLabel(name), bytes: await deps.readSample(name) })));
  const refs = kind && deps.readReference
    ? await Promise.all(styleRefsFor(kind, plan_id).map(async r => ({ name: r.file, label: styleRefLabel(r), bytes: await deps.readReference(r.file) })))
    : [];
  const images = [...products, ...refs];
  // 지금 버전의 계절·원료·타깃·콘셉트 (챗봇으로 바꾼 내용도 이 버전에 저장돼 있어요)
  const brief = { season: content.season, herb: content.herb, purpose: content.purpose, plan: content.plan };

  // 비어 있는 자리를 채울 때는 먼저 자리를 차지해서, 동시에 여러 번 눌러도 이미지는 한 번만 만들어요.
  let claim = null;
  if (!regenerate) {
    claim = await store.claimImage(client, user.id, version.id, idx, deps.now?.() ?? Date.now());
    if (!claim) throw new HttpError(409, "이미지를 만들고 있어요. 잠시 후 다시 확인해 주세요.");
  }
  try {
    const bytes = await deps.editImage({ prompt: buildImagePrompt({ image_prompt: imagePrompt, kind, packaging }, cand, data, palette, brief), images });
    const saved = await store.saveImage(client, user.id, plan_id, version.id, idx, bytes);
    return { idx, url: await urlOf(saved) };
  } catch (e) {
    if (claim) {
      try { await store.releaseClaim(client, user.id, version.id, idx, claim, deps.now?.() ?? Date.now()); }
      catch (r) { console.error("[api] 이미지 자리 풀기 실패", r); }
    }
    throw e;
  }
}
