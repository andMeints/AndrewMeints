const header = document.querySelector(".site-header");
const stickyHeader = window.matchMedia("(min-width: 640px)");

if (header && "ResizeObserver" in window) {
  const syncHeader = () => {
    const height = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-clearance", height + "px");
  };
  new ResizeObserver(syncHeader).observe(header);
  syncHeader();
}

const scrollMotion = window.matchMedia(
  "(prefers-reduced-motion: no-preference) and (forced-colors: none) and (prefers-contrast: no-preference)"
);
const fadeBlocks = Array.from(document.querySelectorAll([
  ".intro-copy",
  ".portrait",
  ".experience > h2",
  ".experience-grid > article",
  ".skills > h2",
  ".skills-grid > div",
  "#projects > :is(h1, h2)",
  ".entry",
  ".case-section > h2",
  ".case-copy",
  ".project-hero",
  ".supporting-figures > .figure",
  ".case-section > p",
  ".case-section > ul",
  ".evidence-table",
].join(", ")));

let scrollFrame = 0;
let anchorScroll = null;
let anchorPending = false;
let hasScrolled = false;

function readPosition(block) {
  const bounds = block.getBoundingClientRect();
  // Measure the layout position, independent of the visual translation.
  const translation = (getComputedStyle(block).translate || "none").split(" ");
  const shift = Number.parseFloat(translation[1]) || 0;
  return { top: bounds.top - shift, bottom: bounds.bottom - shift };
}

function updateFades(showInitial = !hasScrolled) {
  if (!scrollMotion.matches) return;

  const viewportBottom = document.documentElement.clientHeight;
  const viewportTop = stickyHeader.matches ? Math.max(0, header?.getBoundingClientRect().bottom ?? 0) : 0;
  const usableHeight = viewportBottom - viewportTop;
  const band = Math.min(320, Math.max(96, usableHeight * .44), usableHeight * .48);
  const positions = fadeBlocks.map(block => [block, readPosition(block)]);
  const protectedViewport = anchorScroll !== null;
  const expectedOffset = protectedViewport ? anchorScroll - window.scrollY : 0;

  for (const [block, bounds] of positions) {
    const fromTop = bounds.bottom - viewportTop;
    const fromBottom = viewportBottom - bounds.top;
    const distance = Math.min(fromTop, fromBottom);
    const visible = distance > 0;
    const destinationVisible = bounds.bottom > viewportTop + expectedOffset
      && bounds.top < viewportBottom + expectedOffset;
    const protectedBlock = (showInitial && visible)
      || (protectedViewport && (visible || destinationVisible));
    const progress = protectedBlock || band <= 0 ? 1 : Math.max(0, Math.min(1, distance / band));
    const eased = progress * progress * (3 - 2 * progress);
    const zoom = (.9 + .1 * eased).toFixed(3);
    const opacity = .12 * Math.min(1, progress / .12) + .88 * eased;
    const direction = fromTop < fromBottom ? -1 : 1;
    const offset = direction * 24 * (1 - eased);
    const alpha = opacity.toFixed(3);
    const shift = progress === 1 ? "0px" : offset.toFixed(2) + "px";
    if (block.style.getPropertyValue("--scroll-opacity") !== alpha) {
      block.style.setProperty("--scroll-opacity", alpha);
    }
    if (block.style.getPropertyValue("--scroll-shift") !== shift) {
      block.style.setProperty("--scroll-shift", shift);
    }
    if (block.style.getPropertyValue("--scroll-image-scale") !== zoom) {
      block.style.setProperty("--scroll-image-scale", zoom);
    }
  }
}

function scheduleFades() {
  if (!scrollMotion.matches || scrollFrame) return;
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0;
    updateFades();
  });
}

function protectFragment(fragment = location.hash) {
  if (!scrollMotion.matches || !fragment) return;
  let target;
  try {
    target = document.getElementById(decodeURIComponent(fragment.slice(1)));
  } catch {
    return;
  }
  if (!target) return;

  const root = document.documentElement;
  const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  const targetTop = target.getBoundingClientRect().top + window.scrollY;
  anchorScroll = Math.max(0, Math.min(root.scrollHeight - root.clientHeight, targetTop - padding));
  anchorPending = Math.abs(window.scrollY - anchorScroll) > 2;
  updateFades();
}

function syncMotion() {
  if (scrollMotion.matches) {
    for (const block of fadeBlocks) block.dataset.scrollFade = "";
    protectFragment();
    updateFades(true);
  } else {
    anchorScroll = null;
    anchorPending = false;
    for (const block of fadeBlocks) {
      delete block.dataset.scrollFade;
      block.style.removeProperty("--scroll-opacity");
      block.style.removeProperty("--scroll-shift");
      block.style.removeProperty("--scroll-image-scale");
    }
  }
}

syncMotion();
scrollMotion.addEventListener("change", syncMotion);

window.addEventListener("scroll", () => {
  // The first scroll on a fragment visit is the browser's destination jump.
  // The next deliberate scroll resumes position-driven fades.
  if (anchorPending) {
    anchorScroll = window.scrollY;
    anchorPending = false;
  } else if (anchorScroll !== null && Math.abs(window.scrollY - anchorScroll) > 2) {
    anchorScroll = null;
    hasScrolled = true;
  } else if (anchorScroll === null) {
    hasScrolled = true;
  }
  scheduleFades();
}, { passive: true });

window.addEventListener("resize", scheduleFades);
window.addEventListener("load", scheduleFades);
window.addEventListener("pageshow", scheduleFades);
window.addEventListener("hashchange", () => protectFragment());
document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (link) protectFragment(link.hash);
});
