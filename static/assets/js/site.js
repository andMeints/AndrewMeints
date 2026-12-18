const header = document.querySelector(".site-header");

if (header && "ResizeObserver" in window) {
  const syncHeader = () => {
    const height = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-clearance", height + "px");
  };
  new ResizeObserver(syncHeader).observe(header);
  syncHeader();
}

const revealMotion = window.matchMedia(
  "(prefers-reduced-motion: no-preference) and (forced-colors: none) and (prefers-contrast: no-preference)"
);

if (revealMotion.matches) {
  const sections = document.querySelectorAll(".skills, #projects > h2, .entry, .project-hero, .case-section");
  const pending = new Set();
  let scrollFrame = 0;

  function show(section, animate = false) {
    pending.delete(section);
    if (animate) {
      section.dataset.scrollReveal = "entering";
    } else {
      delete section.dataset.scrollReveal;
    }
  }

  function revealVisible(animate, viewportBottom = document.documentElement.clientHeight) {
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    const positions = Array.from(pending, section => [section, section.getBoundingClientRect()]);
    for (const [section, bounds] of positions) {
      if (bounds.top < viewportBottom) show(section, animate && bounds.bottom > headerBottom);
    }
  }

  function revealAnchor() {
    let target = document.querySelector(":target");
    if (!target && location.hash) {
      try {
        target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      } catch {
        return;
      }
    }
    if (!target) return;

    const section = target.closest("[data-scroll-reveal]");
    if (section) show(section);
    // Early fragment navigation can occur after the deferred script runs.
    const root = document.documentElement;
    const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
    const destinationBottom = target.getBoundingClientRect().top - padding + root.clientHeight;
    revealVisible(false, Math.max(root.clientHeight, destinationBottom));
    for (const entering of document.querySelectorAll('[data-scroll-reveal="entering"]')) {
      if (entering.getBoundingClientRect().top < document.documentElement.clientHeight) show(entering);
    }
  }

  for (const section of sections) {
    if (section.getBoundingClientRect().top >= document.documentElement.clientHeight) pending.add(section);
  }
  for (const section of pending) section.dataset.scrollReveal = "pending";
  revealAnchor();

  window.addEventListener("scroll", () => {
    if (scrollFrame || !pending.size) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      revealVisible(true);
    });
  }, { passive: true });

  window.addEventListener("resize", () => revealVisible(false));
  window.addEventListener("hashchange", revealAnchor);
  window.addEventListener("pageshow", event => {
    if (event.persisted) revealVisible(false);
  });

  document.addEventListener("click", event => {
    if (event.target.closest('a[href^="#"]')) window.requestAnimationFrame(revealAnchor);
  });
  document.addEventListener("focusin", event => {
    const section = event.target.closest("[data-scroll-reveal]");
    if (section) show(section);
  });
  document.addEventListener("animationend", event => {
    if (event.animationName === "portfolio-reveal") show(event.target);
  });
  revealMotion.addEventListener("change", () => {
    if (!revealMotion.matches) {
      for (const section of document.querySelectorAll("[data-scroll-reveal]")) show(section);
    }
  });
}
