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
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.classList.toggle("is-dimmed", !entry.isIntersecting);
    }
  }, { rootMargin: "-40px 0px -48px 0px" });

  for (const section of document.querySelectorAll(".skills, .entry, .case-section, .lead-figure")) {
    section.classList.add("scroll-fade");
    observer.observe(section);
  }
}

for (const card of document.querySelectorAll("[data-youtube]")) {
  const actions = card.querySelector(".video-actions");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button";
  button.textContent = "Load video player";
  button.addEventListener("click", () => {
    const frame = document.createElement("iframe");
    frame.className = "video-frame";
    frame.title = card.querySelector("h3").textContent;
    frame.src = "https://www.youtube-nocookie.com/embed/" + card.dataset.youtube;
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    card.append(frame);
    button.remove();
    frame.focus();
  }, { once: true });
  actions.prepend(button);
}
