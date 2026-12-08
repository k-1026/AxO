import { esc } from "./utils/text.js";
import { homeConfig } from "./config/home.js";

const multiline = value => esc(value).replace(/\n/g, "<br>\n");

export function initHome(view, config = homeConfig) {
  const { hero, process, motion } = config;
  const { media, action } = hero;
  view.classList.toggle("home-has-sticky-media", motion.sticky.enabled);
  view.style.setProperty("--home-sticky-top", `${motion.sticky.offsetPx}px`);
  view.style.setProperty("--home-media-height", media.desktopHeight);
  view.style.setProperty("--home-media-mobile-height", media.mobileHeight);
  view.style.setProperty("--home-media-fit", media.fit);
  view.style.setProperty("--home-media-position", media.position);

  view.innerHTML = `
    <div class="home-hero">
      <div class="home-message">
        <p class="home-eyebrow">${esc(hero.eyebrow)}</p>
        <h1>${multiline(hero.title)}</h1>
        <p class="home-copy">${multiline(hero.description)}</p>
        <button class="home-cta" type="button" data-view="${esc(action.view)}">${esc(action.label)}</button>
      </div>
      <figure class="home-showcase">
        <img src="${esc(media.src)}" alt="${esc(media.alt)}" fetchpriority="high">
      </figure>
    </div>
    <section class="home-process" aria-labelledby="home-process-title">
      <h2 id="home-process-title">${esc(process.title)}</h2>
      <ol class="home-steps">
        ${process.steps.map(step => `<li><strong>${esc(step.title)}</strong><span>${esc(step.description)}</span></li>`).join("")}
      </ol>
    </section>`;

  const reveal = motion.reveal;
  if (!reveal.enabled || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  view.style.setProperty("--home-reveal-duration", `${reveal.durationMs}ms`);
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-revealed");
      observer.unobserve(entry.target);
    }
  }, { threshold: reveal.threshold });

  view.querySelectorAll(".home-steps li").forEach((step, index) => {
    step.style.setProperty("--home-reveal-delay", `${index * reveal.staggerMs}ms`);
    observer.observe(step);
  });
}

