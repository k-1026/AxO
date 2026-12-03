/* 스크롤 움직임 (MEJ 2026-12-02, docs/design/HerbHub-디자인-움직임-가이드.md)
   ① 떠오르며 나타나기 · ② 큰 제목이 작아지며 위로 물러나기 · ③ 제품 이미지 천천히 따라오기 · ④ 점수 차오르기
   브라우저가 CSS로 그려요. AI 토큰을 쓰지 않아요. '동작 줄이기'를 켠 사용자·인쇄(PDF) 때는 움직이지 않아요. */

/* ① 화면에 들어오면 떠오르는 것들 (같은 부모 안에서 0.08초씩 차례로) */
const REVEAL = [
  ".home-copy", ".home-steps li",
  ".trend-assist", ".trend-plan", ".season-kw", "#results .card", ".result-actions",
  ".plan-grid > .plan", ".plan-notes",
  ".my-head", ".my-sec", ".ev-row", ".ev-stat"
].join(",");
/* ② 스크롤하면 작아지며 물러나는 큰 제목 */
const SHRINK = [".home-oval", "#title"];
/* ③ 천천히 따라오는 제품 이미지 */
const PARALLAX = ".my-product .visual";

/* 화면 아래 30% 바깥에 닿기만 해도 미리 떠오르기 시작해요 (MEJ 12/3): 스크롤을 멈춰도 바로 아래 내용이 비어 있지 않게,
   그리고 다른 화면에 갔다 돌아왔을 때도 화면 근처 내용은 곧바로 보이게 해요. 키가 큰 칸도 끝이 닿는 순간 시작해요(threshold 0). */
const REVEAL_AHEAD = "0px 0px 30% 0px";
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function initMotion() {
  if (typeof window === "undefined" || !("IntersectionObserver" in window) || reduced()) return;
  document.documentElement.classList.add("motion");

  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("is-in");
      io.unobserve(e.target);
      if (e.target.matches(".ev-chart")) countUp(e.target);
    }
  }, { rootMargin: REVEAL_AHEAD, threshold: 0 });
  /* 점수표(차오르는 막대·올라가는 총점)는 미리 시작하면 안 보이는 곳에서 끝나 버려서, 화면 안에 들어왔을 때 시작해요 */
  const chartIo = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("is-in");
      chartIo.unobserve(e.target);
      countUp(e.target);
    }
  }, { threshold: 0.2 });

  const arm = root => {
    root.querySelectorAll?.(`${REVEAL}, .ev-chart`).forEach(el => {
      if (el.dataset.rv) return;
      el.dataset.rv = "1";
      const sibs = [...el.parentElement.children].filter(x => x.matches(REVEAL));
      el.style.setProperty("--i", Math.min(4, Math.max(0, sibs.indexOf(el))));
      if (el.matches(".ev-chart") && !el.matches(REVEAL)) { chartIo.observe(el); return; }
      el.classList.add("rv");
      io.observe(el);
    });
  };
  arm(document);
  /* 후보 카드·기획안처럼 나중에 그려지는 화면도 잡아요 */
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && arm(n.parentElement || n)))).observe(document.body, { childList: true, subtree: true });

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; shrinkTitles(); parallax(); });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  /* 화면이 바뀌면(메뉴 이동) 다시 계산 */
  new MutationObserver(onScroll).observe(document.body, { attributes: true, attributeFilter: ["data-page"] });
  onScroll();
}

/* ② 제목 위쪽이 화면 위 160px 선을 지나 320px 더 올라갈 때까지: 크기 100%→60%(휴대폰 80%), 위로 40px, 진하기 100%→30% */
function shrinkTitles() {
  const small = window.innerWidth < 640 ? 0.2 : 0.4;
  for (const sel of SHRINK) {
    const el = document.querySelector(sel);
    if (!el || !el.offsetParent) continue;
    const top = el.getBoundingClientRect().top + (parseFloat(el.dataset.shift) || 0);
    const p = Math.max(0, Math.min(1, (160 - top) / 320));
    el.dataset.shift = String(40 * p);
    el.style.transform = p ? `translateY(${(-40 * p).toFixed(1)}px) scale(${(1 - small * p).toFixed(3)})` : "";
    el.style.opacity = p ? (1 - 0.7 * p).toFixed(3) : "";
  }
}

/* ③ 제품 이미지: 화면을 지나가는 동안 위로 최대 24px 더 */
function parallax() {
  const el = document.querySelector(PARALLAX);
  if (!el) return;
  const r = el.getBoundingClientRect(), vh = window.innerHeight;
  if (r.bottom < 0 || r.top > vh) return;
  const p = Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / (vh / 2)));
  el.style.setProperty("--py", `${(p * 12).toFixed(1)}px`);
}

/* ④ 점수표가 보이면 총점 숫자가 0부터 올라가요 (예: 0 → 85점) */
function countUp(chart) {
  const b = chart.querySelector(".ev-avg");
  const m = b && b.textContent.match(/^(\d+)(점.*)$/);
  if (!m) return;
  const to = +m[1], rest = m[2], t0 = performance.now(), dur = 800;
  const step = t => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    b.textContent = `${Math.round(to * e)}${rest}`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
