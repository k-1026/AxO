import { CANDIDATE_CARDS } from "./config/candidate-cards.js";
import { HERB_COLORS } from "./config/herb-colors.js";
import { qty } from "./config/rules.js";
import { lineKey } from "./core/candidates.js";
import { esc, won } from "./utils/text.js";
import { herbIconSvg } from "./herb-icon.js";

export function candidateCardsHtml(results, config = CANDIDATE_CARDS) {
  const credits = new Map();
  const cards = results.map(({ l: line }, index) => {
    /* 실사 사진 대신 둥둥 떠 있는 약재 아이콘 (MEJ 2026-12-03) */
    const photo = config.useIcons ? null : config.photos[line.herb];
    const color = HERB_COLORS[line.herb]?.[0] || "#B59C82";
    const prices = line.lineup.map(([type, label, amount, price]) =>
      `${esc(label)} ${qty(type, amount)} ${won(price)}`
    ).join(" · ");
    const herbName = line.hanja ? `${line.herb}(${line.hanja})` : line.herb;
    if (photo) credits.set(photo.src, photo);

    return `<button class="card candidate-card" type="button" data-k="${esc(lineKey(line))}"
        style="--candidate-enter-delay:${index * config.motion.staggerMs}ms;--candidate-tone:${esc(color)}">
      <div class="candidate-card__media" aria-hidden="true">
        ${config.useIcons ? `<span class="candidate-card__icon">${herbIconSvg(line.herb)}</span>` : `<span class="candidate-card__fallback">${esc(line.herb)}</span>`}
        ${photo ? `<img src="${esc(photo.src)}" alt="" loading="lazy" decoding="async" style="object-position:${esc(photo.position || "center")}">
        <span class="candidate-card__caption">${esc(photo.caption)}</span>` : ""}
        <span class="candidate-card__action">${esc(config.detailLabel)} <span>→</span></span>
      </div>
      <div class="body candidate-card__body">
        <div class="herb">${esc(herbName)} · ${esc(line.purpose)} · ${line.functional ? "기능성 보고 필요" : "일반 화장품"}</div>
        <h3>${esc(line.name)}</h3>
        <div class="price">${prices}</div>
      </div>
    </button>`;
  }).join("");

  const attribution = [...credits.values()].map(photo =>
    `<li><a href="${esc(photo.source)}" target="_blank" rel="noopener noreferrer">${esc(photo.caption)}</a>
      · ${esc(photo.author)} · <a href="${esc(photo.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(photo.license)}</a></li>`
  ).join("");
  const settings = [
    `--candidate-media-desktop:${config.desktopMediaHeight}`,
    `--candidate-media-mobile:${config.mobileMediaHeight}`,
    `--candidate-hover-lift:${config.motion.cardLiftPx}px`,
    `--candidate-duration:${config.motion.transitionMs}ms`,
    `--candidate-photo-scale:${config.motion.photoScale}`,
    `--candidate-photo-shift:${config.motion.photoShiftPx}px`,
    `--candidate-enter-duration:${config.motion.enterMs}ms`,
  ].join(";");

  return `<div class="top3"${config.motion.enabled ? " data-candidate-motion" : ""} style="${esc(settings)}">${cards}</div>
    ${attribution ? `<details class="candidate-credits"><summary>${esc(config.photoCreditsLabel)}</summary><ul>${attribution}</ul></details>` : ""}`;
}
