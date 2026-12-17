# Browser checks

Run the static build and file checker first. From the repository root, with Node.js and npm available, install the browser-only test dependency.

```powershell
npm --prefix tests install
Push-Location tests
npx playwright install chromium firefox webkit
Pop-Location
```

Start each browser audit from the repository root. The runner starts the actual preview server on a free loopback port. Reports and optional screenshots go to the sibling private QA folder.

```powershell
$env:PORTFOLIO_QA_PRODUCTION_SERVER = '1'
node tests/browser-audit.cjs .preview/AndrewMeints ../QA/audit-chromium /AndrewMeints/ final chromium
node tests/browser-audit.cjs .preview/AndrewMeints ../QA/audit-firefox /AndrewMeints/ final firefox
node tests/browser-audit.cjs .preview/AndrewMeints ../QA/audit-webkit /AndrewMeints/ final webkit
```

To test an installed browser, pass `chrome` or `edge` in place of `chromium`. Set `PORTFOLIO_QA_BROWSER` for a nonstandard executable location. Set `PORTFOLIO_QA_RESUME` to the original résumé path when checking its byte-for-byte match. Set `PORTFOLIO_QA_PYTHON` if Python is unavailable on the normal command path.

For a root-path run, regenerate using `python scripts/build.py --preview --base /`, pass `/` as the third argument to the audit script and use a separate report directory. Restore the prefixed build after testing. The audit captures available engine versions, route and viewport outcomes, screenshot evidence, and Chromium performance measurements. Check full browser zoom and physical devices separately where available.

The report distinguishes WebKit’s native Tab traversal from programmatic focus and Enter activation when its headless keyboard defaults skip links.

The route and performance matrix substitutes a local response for the two exact, expected YouTube embeds. Verify real remote video playback separately in an isolated browser.
