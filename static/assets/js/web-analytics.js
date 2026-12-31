(() => {
  "use strict";

  const loader = document.currentScript;
  const settings = document.querySelector(".web-analytics-settings");
  if (!loader || !settings) return;

  const preferenceKey = "andrew-meints.web-analytics.off";
  const status = settings.querySelector(".web-analytics-status");
  const toggle = settings.querySelector(".web-analytics-toggle");
  const privacySignal = navigator.globalPrivacyControl === true ||
    [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack]
      .some(value => value === "1" || value === "yes");
  const knownReferrers = new Set([
    ...loader.dataset.analyticsReferrers.split(" "),
    "https://andmeints.github.io/",
    "https://www.google.com/",
    "https://www.bing.com/",
    "https://duckduckgo.com/",
    "https://www.linkedin.com/",
    "https://linkedin.com/",
    "https://github.com/",
  ]);
  const canonical = loader.dataset.analyticsUrl;
  const eligible = Boolean(canonical) && location.href === canonical &&
    (!document.referrer || knownReferrers.has(document.referrer));
  let disabled;

  function updateSettings() {
    try {
      disabled = localStorage.getItem(preferenceKey) === "1";
      toggle.hidden = privacySignal;
    } catch {
      disabled = true;
      toggle.hidden = true;
      status.textContent = "Analytics is off because this browser cannot store this setting.";
      return;
    }
    toggle.textContent = disabled ? "Turn on analytics" : "Turn off analytics";
    status.textContent = privacySignal
      ? "Analytics is off because your browser sends a privacy signal."
      : disabled ? "Analytics is off for future page loads in this browser." :
        "Analytics is enabled on eligible page loads in this browser.";
  }

  toggle.addEventListener("click", () => {
    try {
      if (disabled) localStorage.removeItem(preferenceKey);
      else localStorage.setItem(preferenceKey, "1");
    } catch {
      status.textContent = "This browser could not save the change.";
      return;
    }
    updateSettings();
  });
  window.addEventListener("storage", event => {
    if (event.key === preferenceKey || event.key === null) updateSettings();
  });
  updateSettings();
  settings.hidden = false;
  if (!eligible || disabled || privacySignal) return;

  const beacon = document.createElement("script");
  beacon.type = "module";
  beacon.referrerPolicy = "no-referrer";
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.dataset.cfBeacon = JSON.stringify({ token: "559fd0d8ae264e798411988b96dd3936", spa: false });
  document.head.append(beacon);
})();
