/* 이미지 자동 생성 (HSJ 2026-12-04): 기획안 글을 다 쓰면 버튼 없이 제품 샘플 → 패키징 → 팝업을 차례로 만들어요.
   브라우저 없이 확인하려고 화면(document)은 아주 작은 가짜로, 서버 호출(callApi)은 흉내 내요. */
import { describe, it, expect, vi, beforeEach } from "vitest";

/* ── 가짜 화면: 마이 기획실 칸(root)과 이미지 칸([data-story]) ── */
/* 진짜 브라우저처럼 dataset 값은 늘 문자열로 저장해요 */
const dataset = () => new Proxy({}, { set(t, k, v) { t[k] = String(v); return true; } });
const slotEl = idx => ({ dataset: { story: String(idx) }, innerHTML: "" });
/* 기획안 본문(.my-main): 위쪽 안내 칸(.my-notice)만 흉내 내요 */
const main = {
  notice: null,
  querySelector(sel) {
    if (sel === ".my-notice") return main.notice;
    if (sel === ".my-back") return { insertAdjacentHTML() { main.notice = { innerHTML: "" }; } };
    return null;
  },
  querySelectorAll: () => []
};
const root = {
  dataset: dataset(), html: "", slots: [], renders: 0,
  set innerHTML(v) { this.html = v; this.renders += 1; main.notice = null; this.slots = [...v.matchAll(/data-story="(\d)"/g)].map(m => slotEl(Number(m[1]))); },
  get innerHTML() { return this.html; },
  querySelector: sel => (sel === ".my-side" ? { innerHTML: "", appendChild() {} } : sel === ".my-main" ? main : null),
  querySelectorAll(sel) { return sel === "[data-story]" ? root.slots : []; },
  handlers: {},
  addEventListener(type, fn) { this.handlers[type] = fn; }
};
vi.stubGlobal("document", { querySelector: sel => (sel === "#view-my .page" ? root : null), getElementById: () => null, addEventListener() {} });
vi.stubGlobal("window", { addEventListener() {}, confirm: () => true, __myLinesResize: true });

/* ── 가짜 서버 ── */
const server = { urls: [], queued: [], stopped: {}, visualOn: true, versions: [1], latest: 1, calls: [], onVisual: null };
const planGet = body => {
  const v = body.version_no ?? server.latest;
  return {
    plan: { id: body.plan_id, season: "여름", herb: "어성초", purpose: "모공·피지" },
    version: { version_no: v, content: { plan: { concept_name: "테스트", products: [] }, designs: [{}, {}] } },
    versions: server.versions, latest_version_no: server.latest,
    visual_on: server.visualOn, image_layout: "story", image_urls: [...server.urls], image_queued: [...server.queued], image_stopped: { ...server.stopped }
  };
};
vi.mock("../src/plan/api.js", () => {
  class AuthRequired extends Error {}
  class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
  return {
    AuthRequired, ApiError,
    callApi: async (path, body) => {
      if (path === "/api/plan-get") return planGet(body);
      if (path === "/api/plan-visual") {
        server.calls.push(body.idx);
        if (server.onVisual) await server.onVisual(body);
        server.urls[body.idx] = `https://img/${body.idx}.png`;
        return { idx: body.idx, url: server.urls[body.idx] };
      }
      throw new Error(`모르는 경로 ${path}`);
    }
  };
});
vi.mock("../src/lib/supabase.js", () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: null }) };
  return { hasSupabase: true, supabase: { from: () => q, auth: { onAuthStateChange() {} } } };
});
vi.mock("../src/app.js", () => ({ productVisual: () => "", evidenceChartFor: () => "", pickError: () => "" }));
vi.mock("../src/chat/chat.js", () => ({ mountEditChat: () => ({}) }));

const { openPlan, autoVisuals, initMy } = await import("../src/plan/my.js");
initMy();
const { ApiError } = await import("../src/plan/api.js");

beforeEach(() => {
  Object.assign(server, { urls: [], queued: [], stopped: {}, visualOn: true, versions: [1], latest: 1, calls: [], onVisual: null });
  root.dataset = dataset(); root.innerHTML = ""; root.renders = 0;
});
const start = async (id = "p1") => { await openPlan(id); await autoVisuals(id); };

describe("이미지 자동 생성", () => {
  it("제품 샘플 → 패키징 → 팝업 순서로 3장을 만들어요", async () => {
    await start();
    expect(server.calls).toEqual([0, 1, 2]);
    const slots = root.slots.map(s => s.innerHTML);
    [0, 1, 2].forEach(i => expect(slots[i]).toContain(`https://img/${i}.png`));
    expect(slots.join("")).not.toContain("자동으로 만들어요");
  });

  it("이미지가 생겨도 화면 전체를 다시 그리지 않아요 ('불러오는 중' 화면 없이 이미지 칸만 바뀌어요)", async () => {
    await openPlan("p1");
    const rendersAfterOpen = root.renders;
    await autoVisuals("p1");
    expect(root.renders).toBe(rendersAfterOpen);
    expect(root.html).not.toContain("불러오는 중");
  });

  it("이미 있는 이미지는 건너뛰어요", async () => {
    server.urls = ["https://img/old0.png"];
    await start();
    expect(server.calls).toEqual([1, 2]);
  });

  it("만드는 동안 지금 칸은 '만드는 중', 다음 칸은 '다음에 자동으로'로 보여요 (버튼 없음)", async () => {
    const seen = {};
    server.onVisual = ({ idx }) => { if (idx === 1) root.slots.forEach(s => { seen[s.dataset.story] = s.innerHTML; }); };
    await start();
    expect(seen[0]).toContain("https://img/0.png");
    expect(seen[0]).not.toContain("다시 만들기");
    expect(seen[1]).toContain("제품 패키징 이미지를 만드는 중이에요");
    expect(seen[2]).toContain("제품 패키징 이미지 다음에 자동으로 만들어요.");
    expect(Object.values(seen).join("")).not.toContain("data-visual");
  });

  it("하루 예산이 다 차는 등 오류가 나면 멈추고 이유를 보여 줘요", async () => {
    server.onVisual = ({ idx }) => { if (idx === 1) { server.queued = [1]; throw new ApiError("하루 예산을 다 써서 대기열에 넣었어요.", 429); } };
    await start();
    expect(server.calls).toEqual([0, 1]);
    expect(main.notice.innerHTML).toContain("하루 예산을 다 써서 대기열에 넣었어요.");
    expect(root.slots.find(s => s.dataset.story === "1").innerHTML).toContain("대기 중이에요");
    expect(root.slots.find(s => s.dataset.story === "0").innerHTML).toContain("https://img/0.png");
    expect(root.slots.map(s => s.innerHTML).join("")).not.toContain("자동으로 만들어요");
  });

  it("지난 시도가 멈춘 이미지가 있으면 거기서 멈추고 [다시 만들기]를 보여 줘요", async () => {
    server.urls = ["https://img/old0.png"];
    server.stopped = { 1: "받은 이미지를 저장하지 못했어요." };
    await start();
    expect(server.calls).toEqual([]);
    expect(root.slots.find(s => s.dataset.story === "1").innerHTML).toContain("다시 만들기");
  });

  it("다른 기획안으로 옮기면 멈춰요", async () => {
    server.onVisual = ({ idx }) => { if (idx === 0) root.dataset.plan = "p2"; };
    await start();
    expect(server.calls).toEqual([0]);
  });

  it("관리자 설정이 꺼져 있으면 만들지 않아요", async () => {
    server.visualOn = false;
    await start();
    expect(server.calls).toEqual([]);
  });

  it("최신 버전이 아니면 만들지 않아요", async () => {
    server.versions = [1, 2]; server.latest = 2;
    await openPlan("p1", 1);
    await autoVisuals("p1");
    expect(server.calls).toEqual([]);
  });
});

/* 사용자가 직접 누르는 [이미지 만들기]·[다시 만들기]도 화면 전체를 다시 그리지 않아요 (HSJ 12/4) */
const flush = () => new Promise(r => setTimeout(r, 0));
async function press(idx, regen = false) {
  const slot = root.slots.find(s => s.dataset.story === String(idx));
  const btn = { dataset: { visual: String(idx), ...(regen ? { regen: "1" } : {}) }, closest: sel => (sel === "button" ? btn : slot) };
  root.handlers.click({ target: { closest: () => btn } });
  for (let i = 0; i < 20; i++) await flush();
  return slot;
}

describe("버튼으로 만드는 이미지", () => {
  it("[이미지 만들기]: 그 칸에만 이미지가 나오고 '불러오는 중' 화면이 없어요", async () => {
    server.urls = ["https://img/old0.png"];
    await openPlan("p1");
    const rendersAfterOpen = root.renders;
    const slot = await press(1);
    expect(server.calls).toEqual([1]);
    expect(slot.innerHTML).toContain("https://img/1.png");
    expect(root.renders).toBe(rendersAfterOpen);
  });

  it("실패하면 위 안내 칸에 이유를 보여 주고, 화면 전체는 그대로예요", async () => {
    server.urls = ["https://img/old0.png"];
    server.onVisual = () => { server.stopped = { 2: "받은 이미지를 저장하지 못했어요." }; throw new ApiError("이미지를 만들지 못했어요.", 502); };
    await openPlan("p1");
    const rendersAfterOpen = root.renders;
    const slot = await press(2);
    expect(main.notice.innerHTML).toContain("이미지를 만들지 못했어요.");
    expect(slot.innerHTML).toContain("다시 만들기");
    expect(root.renders).toBe(rendersAfterOpen);
  });
});
