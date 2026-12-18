const header = document.querySelector(".site-header");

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
  ".skills > h2",
  ".skills-grid > div",
  "#projects > h2",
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

function updateFades(showInitial = false) {
  if (!scrollMotion.matches) return;

  const viewportBottom = document.documentElement.clientHeight;
  const viewportTop = header?.getBoundingClientRect().bottom ?? 0;
  const band = Math.min(132, Math.max(36, (viewportBottom - viewportTop) * .24));
  const positions = fadeBlocks.map(block => [block, block.getBoundingClientRect()]);
  const protectedViewport = anchorScroll !== null;
  const expectedOffset = protectedViewport ? anchorScroll - window.scrollY : 0;

  for (const [block, bounds] of positions) {
    const visible = bounds.bottom > viewportTop && bounds.top < viewportBottom;
    const destinationVisible = bounds.bottom > viewportTop + expectedOffset
      && bounds.top < viewportBottom + expectedOffset;
    const distance = Math.min(bounds.bottom - viewportTop, viewportBottom - bounds.top);
    const progress = Math.max(0, Math.min(1, distance / Math.min(band, Math.max(1, bounds.height))));
    const opacity = ((showInitial && visible) || (protectedViewport && (visible || destinationVisible)))
      ? 1
      : progress * progress * (3 - 2 * progress);
    const value = opacity.toFixed(3);
    if (block.style.getPropertyValue("--scroll-opacity") !== value) {
      block.style.setProperty("--scroll-opacity", value);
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
