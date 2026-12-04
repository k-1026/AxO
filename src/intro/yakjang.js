/* HerbHub 첫 진입 인트로: 전통 약장(서랍장). 모양은 yakjang.css (시안 디자인 그대로).
   - 마우스: 커서가 닿은 서랍 한 칸만 부드럽게 열려요.
   - 클릭: 서랍이든 약장 틀이든 아무 곳이나 누르면 메인으로 가요.
     템플릿처럼 약장이 사라져 빈 바탕만 잠깐 남고 → 인트로가 걷히며 → 메인(상단바·내용)이 천천히 나타나요.
   - 터치: 첫 터치는 서랍만 열고, 열린 서랍을 한 번 더 누르면 메인으로 가요.
   - 키보드: 약장에 초점을 두고 Enter/Space. */
import { showView } from "../app.js";
import openingClip from "./yakryeong-intro.mp4?url";

/* 상단 5행 × 6열 = 작은 서랍 30개 (앞판에는 이름을 손잡이 양쪽에: 두 글자는 1+1, 세 글자는 1+2)
   약재 이름은 대한민국약전(KP 12)·약전외한약규격집(KHP) 이름 그대로 (한국한의학연구원 한약기원사전 확인, 2026-11-26) */
const SMALL_HERBS = [
  ["인삼", "원기 회복 · 보양"], ["감초", "조화 · 온중"], ["당귀", "보혈 · 순환"], ["천궁", "행기 · 활혈"], ["작약", "양혈 · 진정"], ["숙지황", "자음 · 보신"],
  ["황기", "보기 · 승양"], ["백출", "건비 · 익기"], ["복령", "이수 · 안신"], ["진피", "이기 · 건위"], ["반하", "조습 · 화담"], ["육계", "온중 · 산한"],
  ["생강", "해표 · 온위"], ["대추", "보비 · 화약"], ["길경", "선폐 · 이인"], ["황금", "청열 · 안태"], ["목향", "행기 · 지통"], ["맥문동", "윤폐 · 청심"],
  ["시호", "해열 · 소간"], ["황련", "청열 · 조습"], ["황백", "사화 · 해독"], ["치자", "제번 · 청열"], ["연교", "청열 · 산결"], ["금은화", "해독 · 소풍"],
  ["박하", "소풍 · 청두"], ["형개", "거풍 · 해표"], ["방풍", "거풍 · 승습"], ["독활", "거풍 · 지통"], ["강활", "산한 · 거풍"], ["우슬", "활혈 · 강근"]
];
/* 하단 1행 × 3열 = 큰 서랍 3개 */
const LARGE_HERBS = [["오미자", "수렴 · 생진"], ["구기자", "자보 · 명목"], ["산수유", "보익 · 고삽"]];

const LEAVE_MS = 380;  // 약장이 사라지는 시간 (빈 바탕만 남음)
const GONE_MS = 450;   // 인트로 바탕이 걷히는 시간
const PAGE_IN_MS = 1200; // 메인이 나타나는 애니메이션 시간

/* 서랍을 열면 서랍 안에 담긴 약초가 앞판 위로 보여요: public/IMAGE/HERBS/{약재 이름}.png (팀이 GPT로 만든 이미지, 예: 인삼.png)
   배경이 투명한 PNG 가 좋아요. 그림이 아직 없는 약재는 지금처럼 보여요 (아래 error 처리) */
const HERB_IMG_BASE = `${import.meta.env.BASE_URL}IMAGE/HERBS/`;
const herbImage = name => HERB_IMG_BASE + encodeURIComponent(name) + ".png";

const drawerHtml = ([name, note], large) => `
  <div class="drawer-slot ${large ? "is-large" : "is-small"}" data-drawer="${name}">
    <div class="drawer-cavity"><span class="drawer-cavity-herb">${note}</span></div>
    <div class="drawer-box">
      <div class="drawer-top-wall"></div>
      <div class="drawer-side-left"></div>
      <div class="drawer-side-right"></div>
      <div class="drawer-bottom-wall"></div>
      <img class="drawer-herb-img" src="${herbImage(name)}" alt="${name}" decoding="async">
      <div class="drawer-front${name.length > 2 ? " is-long" : ""}">
        <span class="herb-char">${name[0]}</span>
        <span class="brass-ring" aria-hidden="true"></span>
        <span class="herb-char">${[...name.slice(1)].map(c => `<span>${c}</span>`).join("")}</span>
      </div>
    </div>
  </div>`;

/* 은은한 나무 서랍 마찰음 (시안 그대로). 브라우저가 막으면 조용히 넘어가요 */
let audioCtx = null;
function playWoodDrawerSound() {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    const duration = 0.16;
    const size = audioCtx.sampleRate * duration;
    const buffer = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((i / size) * Math.PI) * 0.14;
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(220, audioCtx.currentTime);
    filter.Q.setValueAtTime(2.4, audioCtx.currentTime);
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
    noise.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
    noise.start();
  } catch { /* 오디오 정책 제한 */ }
}


function playOpening(root, stage) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "yj-opening";
  skip.setAttribute("aria-label", "인트로 건너뛰기");

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("aria-hidden", "true");
  skip.appendChild(video);
  stage.hidden = true;
  root.prepend(skip);

  let done = false;
  const finish = () => {
    if (done || !skip.isConnected) return;
    done = true;
    clearTimeout(deadline);
    const restoreFocus = document.activeElement === skip;
    video.pause();
    stage.hidden = false;           // 약장을 먼저 보이게 하고
    skip.classList.add("is-done");  // 영상은 그 위에서 천천히 걷혀요
    setTimeout(() => skip.remove(), 650);
    if (restoreFocus) stage.focus({ preventScroll: true });
  };
  // 인트로 영상(약 9초: 약전골목 → 닫힌 약방 문 열기 → 서랍 하나 열기 → 서랍 쪽으로 점점 확대 → 약장)이 끝나면 넘어가요. 영상이 멈춰도 이 시간 뒤에는 넘어가요
  const deadline = setTimeout(finish, 13000);
  skip.addEventListener("click", finish, { once: true });
  video.addEventListener("ended", finish, { once: true });
  video.addEventListener("error", finish, { once: true });
  video.src = openingClip;
  video.play().catch(finish);
}

/* 영상 마지막 장면과 약장을 100% 포개기
   영상(1920×1080)은 화면을 가득 채우도록(object-fit: cover) 가운데 기준으로 늘어나요.
   약장도 1920×1080 판(.yj-frame) 위에 그 크기 그대로 그리고, 판을 영상과 같은 배율·같은 가운데로 늘리면
   어떤 화면 크기에서도 영상 속 약장과 실제 약장이 같은 자리에 겹쳐요.
   FRAME_FIX: 영상 마지막 장면은 이 판의 약장보다 0.5% 크고 1.8px 오른쪽 · 19.7px 아래에 있어요 (두 화면을 겹쳐 잰 값).
   영상에서 약장이 잘려 보이는 화면(세로로 긴 휴대폰 등)이나 폭 768px 이하 화면은 지금처럼 화면에 맞춘 약장을 그대로 써요. */
const FRAME_W = 1920, FRAME_H = 1080;
const FRAME_FIX = { scale: 1.005, dx: 1.8, dy: 19.7 };
/* 판 위 약장이 차지하는 자리 (가운데 기준 거리, 그림자·여유 포함) — 이 범위가 화면 안에 다 들어올 때만 맞춰요 */
const CABINET_HALF_W = 335, CABINET_UP = 280, CABINET_DOWN = 360;

function fitToOpeningFrame(root) {
  const frame = root.querySelector(".yj-frame");
  const vw = window.innerWidth, vh = window.innerHeight;
  const k = Math.max(vw / FRAME_W, vh / FRAME_H); // 영상과 같은 배율 (cover)
  const s = k * FRAME_FIX.scale;
  const hintRoom = Math.max(vh * 0.06, 28) + 40; // 아래 안내 문구 자리
  const fits = vw > 768
    && CABINET_HALF_W * s <= vw / 2 - 8
    && CABINET_UP * s <= vh / 2 - 8
    && CABINET_DOWN * s + FRAME_FIX.dy * k <= vh / 2 - hintRoom;
  root.classList.toggle("is-framed", fits);
  frame.style.transform = fits
    ? `scale(${k}) translate(${FRAME_FIX.dx}px, ${FRAME_FIX.dy}px) scale(${FRAME_FIX.scale})`
    : "";
}

export function initYakjang() {
  const root = document.createElement("div");
  root.className = "yj-intro";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "HerbHub 입장");
  root.innerHTML = `
    <div class="yj-frame">
    <div class="cabinet-stage" role="button" tabindex="0" aria-label="약장을 열고 HerbHub로 입장하기">
      <div class="yakjang-wrapper">
        <div class="yakjang-left-wing" aria-hidden="true"></div>
        <div class="yakjang-top-panel" aria-hidden="true"></div>
        <div class="yakjang-top-roof" aria-hidden="true"></div>
        <div class="yakjang-body">
          <div class="yj-grid-small">${SMALL_HERBS.map(h => drawerHtml(h, false)).join("")}</div>
          <div class="yj-grid-large">${LARGE_HERBS.map(h => drawerHtml(h, true)).join("")}</div>
        </div>
        <div class="yakjang-legs" aria-hidden="true"><div class="yakjang-leg"></div><div class="yakjang-leg"></div><div class="yakjang-leg"></div><div class="yakjang-leg"></div></div>
        <div class="yakjang-floor-shadow" aria-hidden="true"></div>
      </div>
    </div>
    </div>
    <p class="yj-hint" aria-hidden="true">서랍을 열어 출시기획실로 들어가세요</p>`;
  document.body.appendChild(root);
  document.body.style.overflow = "hidden"; // 인트로 동안 뒤 페이지가 스크롤되지 않게

  const stage = root.querySelector(".cabinet-stage");
  fitToOpeningFrame(root);
  const onResize = () => fitToOpeningFrame(root);
  window.addEventListener("resize", onResize);
  let openSlot = null, leaving = false, lastPointer = "mouse";

  function open(slot) {
    if (leaving || slot === openSlot) return;
    openSlot?.classList.remove("is-open");
    slot.classList.add("is-open");
    openSlot = slot;
    playWoodDrawerSound();
  }
  function close(slot) {
    if (leaving) return;
    slot.classList.remove("is-open");
    if (openSlot === slot) openSlot = null;
  }

  /* 템플릿식 전환: 약장 사라짐 → 빈 바탕 → 인트로 걷힘 → 메인이 천천히 나타남 */
  function enter() {
    if (leaving) return;
    leaving = true;
    showView("launch");
    root.classList.add("is-leaving");
    setTimeout(() => {
      document.body.style.overflow = "";
      document.body.classList.add("page-entering");
      root.classList.add("is-gone");
      setTimeout(() => { root.remove(); window.removeEventListener("resize", onResize); }, GONE_MS);
      setTimeout(() => document.body.classList.remove("page-entering"), PAGE_IN_MS);
    }, LEAVE_MS);
  }

  /* 약초 그림: 불러와지면 서랍이 열릴 때 서랍 위로 약초가 보여요. 아직 없으면(404) 그림을 지워요 */
  root.querySelectorAll(".drawer-herb-img").forEach(img => {
    const ok = () => img.closest(".drawer-slot")?.classList.add("has-img");
    if (img.complete && img.naturalWidth) ok();
    else { img.addEventListener("load", ok, { once: true }); img.addEventListener("error", () => img.remove(), { once: true }); }
  });

  root.querySelectorAll("[data-drawer]").forEach(slot => {
    slot.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") open(slot); });
    slot.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") close(slot); });
  });
  stage.addEventListener("pointerdown", e => { lastPointer = e.pointerType || "mouse"; });
  stage.addEventListener("click", e => {
    if (lastPointer !== "mouse") {
      // 터치: 첫 터치는 그 서랍만 열고, 열린 서랍을 다시 누르면 입장
      const slot = e.target.closest("[data-drawer]");
      if (slot && slot !== openSlot) { open(slot); return; }
    }
    enter();
  });
  stage.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); enter(); }
  });

  playOpening(root, stage);
}
