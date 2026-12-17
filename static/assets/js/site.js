const header = document.querySelector(".site-header");

if (header && "ResizeObserver" in window) {
  const syncHeader = () => {
    const height = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-clearance", height + "px");
  };
  new ResizeObserver(syncHeader).observe(header);
  syncHeader();
}

if ("IntersectionObserver" in window) {
  const sections = document.querySelectorAll(".intro, .skills, .entry, .case-section, .project-hero");
  let observer;
  let bandTop;
  let bandBottom;
  let lastScroll = window.scrollY;
  let scrollFrame = 0;

  function updateFade(section, bounds) {
    if (bounds.bottom < bandTop) {
      section.dataset.fadeEdge = "top";
    } else if (bounds.top > bandBottom) {
      section.dataset.fadeEdge = "bottom";
    } else {
      delete section.dataset.fadeEdge;
    }
  }

  function observeReadingBand() {
    const height = document.documentElement.clientHeight;
    const edge = Math.round(Math.min(140, height * 0.18));
    const stickyHeight = header ? header.getBoundingClientRect().height : 0;
    bandTop = Math.round(Math.min(stickyHeight + edge, height * 0.53));
    bandBottom = height - edge;

    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        updateFade(entry.target, entry.boundingClientRect);
      }
    }, { rootMargin: `-${bandTop}px 0px -${edge}px 0px` });

    for (const section of sections) {
      section.classList.add("scroll-fade");
      observer.observe(section);
    }
  }

  observeReadingBand();
  window.addEventListener("resize", observeReadingBand);

  window.addEventListener("scroll", () => {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      const delta = Math.abs(window.scrollY - lastScroll);
      lastScroll = window.scrollY;
      if (delta < bandBottom - bandTop) return;

      // A scroll jump can skip the entire band without firing the observer.
      const positions = Array.from(sections, section => [section, section.getBoundingClientRect()]);
      for (const [section, bounds] of positions) updateFade(section, bounds);
    });
  }, { passive: true });
}
