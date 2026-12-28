
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const playwright = require(process.env.PORTFOLIO_QA_RUNTIME || 'playwright');

const root = path.resolve(process.argv[2] ?? '.preview/AndrewMeints');
const output = path.resolve(process.argv[3] ?? '../QA/browser-audit');
const prefix = process.argv[4] ?? '/AndrewMeints/';
const phase = process.argv[5] ?? 'final';
const engine = process.argv[6] ?? 'edge';
const expectedCases = ['top-loader-classifier', 'wii-remote', 'cnc-machining',
  'powered-brace', 'plant-watering', 'air-piston-machining', 'aircraft-cfd',
  'motor-stand', 'lidar-occupancy',
  'seven-segment', 'matlab-connect-four'];
const routes = ['', 'projects/', 'contact/', ...(phase === 'example' ? expectedCases.slice(0, 1)
  : expectedCases).map(slug => 'projects/' + slug + '/'), 'nonexistent/deep/path/'];
const standard = [[320,568], [360,800], [390,844], [430,932], [568,320], [768,1024],
  [820,1180], [1024,768], [1280,720], [1440,900], [1920,1080]];
const boundary = [639,640,641,767,768,769,959,960,961].map(width => [width, 900]);
const sweep = Array.from({length: 41}, (_, idx) => [320 + 32 * idx, 900]);
const viewports = phase === 'example' ? standard.filter(([width]) => [320,768,1440].includes(width))
  : [...standard, ...boundary];
const useProductionServer = process.env.PORTFOLIO_QA_PRODUCTION_SERVER === '1';
let producedServer;
const screenshotWidths = new Set(phase === 'example' ? [320,768,1440] : [390,1440]);
const report = { phase, engine, prefix, routeCount: routes.length,
  plan: {viewports, sweep:phase === 'example' ? [] : sweep}, checks: [], failures: [], performance: [] };
fs.mkdirSync(output, {recursive: true});

const nameFor = route => route === '' ? 'home' : route.startsWith('nonexistent') ? '404' : route.replace(/\/$/, '').split('/').at(-1);
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const type = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.pdf':'application/pdf',
  '.svg':'image/svg+xml','.ico':'image/x-icon'};
const server = http.createServer((req, res) => {
  const requestPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  const requested = requestPath.startsWith(prefix) ? requestPath.slice(prefix.length) : '../';
  let file = path.resolve(root, requested);
  if (requestPath.endsWith('/')) file = path.join(file, 'index.html');
  const found = file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
  if (!found) file = path.join(root, '404.html');
  const bytes = fs.readFileSync(file);
  res.writeHead(found ? 200 : 404, {'Content-Type':type[path.extname(file)] || 'application/octet-stream',
    'Content-Length':bytes.length, 'Cache-Control':'no-store'});
  res.end(bytes);
});
const expectIt = (condition, message, where = {}) => {
  if (!condition) report.failures.push({...where, message});
};
const navigate = async (page, url) => {
  const response = await page.goto(url, {waitUntil:'load'});
  await page.evaluate(() => document.fonts.ready);
  return response.status();
};
const checkLayout = page => page.evaluate(() => {
  const faults = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1) faults.push('viewport horizontally overflows');
  const visible = node => {
    const rect = node.getBoundingClientRect();
    return !!(rect.height && rect.width && getComputedStyle(node).visibility === 'visible');
  };
  const groups = [...document.querySelectorAll('header, header nav, header nav > div, footer nav, ' +
    'main .actions, main .project-grid, main .skills-grid, main .intro, ' +
    'main .feature > a, main .supporting-figures, main .case-meta')];
  for (const box of groups) {
    const children = Array.from(box.children).filter(visible);
    for (let i = 0; i < children.length; ++i) {
      const a = children[i].getBoundingClientRect();
      for (const other of children.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
          faults.push('siblings intersect in ' + (box.className || box.tagName) + ': ' +
            children[i].tagName + ' and ' + other.tagName);
        }
      }
    }
  }
  for (const el of document.querySelectorAll('main a, header a, footer a, h1, h2, figcaption')) {
    if (!visible(el)) continue;
    const box = el.getBoundingClientRect();
    const own = getComputedStyle(el);
    if (box.right > window.innerWidth + 1 && own.position !== 'absolute') {
      faults.push('extends past right edge: ' + el.textContent.trim().slice(0, 65));
    }
    if (own.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 1) {
      faults.push('clipped text: ' + el.textContent.trim().slice(0, 65));
    }
  }
  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0) faults.push('broken image: ' + img.src);
    if (!img.hasAttribute('alt')) faults.push('missing alt attribute: ' + img.src);
    if (!Number(img.getAttribute('width')) || !Number(img.getAttribute('height'))) faults.push('missing intrinsic dimensions: ' + img.src);
  }
  return [...new Set(faults)];
});
const contrastAudit = page => page.evaluate(() => {
  const issues = [];
  const channels = value => value.match(/[\d.]+/g)?.map(Number) || [];
  const linearize = value => {
    const s = value / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  };
  const brightness = ([r,g,b]) => .2126 * linearize(r) + .7152 * linearize(g) + .0722 * linearize(b);
  const effectiveBackground = element => {
    for (let current = element; current; current = current.parentElement) {
      const result = channels(getComputedStyle(current).backgroundColor);
      if (result.length === 3 || result[3] === 1) return result;
    }
    return [255,255,255];
  };
  for (const element of document.querySelectorAll('h1, h2, h3, p, dd, dt, li, figcaption, a')) {
    if (!element.textContent.trim() || element.querySelector('h3') || !element.getBoundingClientRect().width) continue;
    const style = getComputedStyle(element);
    const foreground = channels(style.color);
    if (foreground.length !== 3) continue;
    const fg = brightness(foreground), bg = brightness(effectiveBackground(element));
    const contrast = (Math.max(fg,bg) + .05) / (Math.min(fg,bg) + .05);
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.6667 &&
      parseInt(style.fontWeight,10) >= 700);
    if (contrast < (large ? 3 : 4.5)) issues.push({text:element.textContent.trim().slice(0,80),contrast});
  }
  return issues;
});
const keyboard = async (page, where) => {
  await page.keyboard.press('Tab');
  const focusDetails = () => page.evaluate(() => {
    const target = document.activeElement;
    const style = getComputedStyle(target);
    const bounds = target.getBoundingClientRect();
    return {hash:target.hash, outline:style.outlineStyle, visibility:style.visibility, top:bounds.top};
  });
  let first = await focusDetails();
  if (engine === 'webkit' && !first.hash) {
    // Windows Playwright WebKit does not use its browser's full keyboard
    // access setting by default. Check focused link behavior independently.
    await page.getByRole('link', {name:'Skip to content', exact:true}).focus();
    first = await focusDetails();
    expectIt(first.hash && first.outline !== 'none' && first.visibility === 'visible' && first.top >= 0,
      'focused skip link should be visible with an outline', {...where, first});
    await page.keyboard.press('Enter');
    const skipActivated = (await page.evaluate(() => location.hash)) === first.hash;
    expectIt(skipActivated, 'keyboard Enter failed to activate focused skip link', where);
    report.checks.push({...where, check:'keyboard', first, skipActivated,
      limitation:'default Windows WebKit did not Tab to links; focus and keyboard activation checked independently'});
    return;
  }
  expectIt(first.hash && first.outline !== 'none' && first.visibility === 'visible' && first.top >= 0,
    'first Tab should make the skip link visible with a focus outline', {...where, first});
  const headerOrder = [];
  for (let idx = 0; idx < 5; idx++) {
    await page.keyboard.press('Tab');
    headerOrder.push(await page.evaluate(() => {
      const target = document.activeElement;
      const bounds = target.getBoundingClientRect();
      return {text:target.textContent.trim(), left:bounds.left, row:Math.round(bounds.top)};
    }));
  }
  for (let idx = 1; idx < headerOrder.length; idx++) {
    const previous = headerOrder[idx - 1];
    const current = headerOrder[idx];
    expectIt(current.row >= previous.row - 2 &&
      (current.row > previous.row + 2 || current.left >= previous.left),
      'keyboard order jumps against visual header reading order', {...where,headerOrder});
  }
  for (let idx = 0; idx < 5; idx++) await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  expectIt((await page.evaluate(() => new URL(location.href).hash)) === first.hash,
    'skip link activation failed', where);
  const sequence = [];
  for (let i = 0; i < 18; i++) {
    await page.keyboard.press('Tab');
    sequence.push(await page.evaluate(() => {
      const el = document.activeElement;
      return {text:el.textContent.trim().slice(0, 70), href:el.getAttribute('href'), outline:getComputedStyle(el).outlineStyle};
    }));
  }
  expectIt(sequence.some(el => el.href?.endsWith('/andrew-meints-resume.pdf') || el.href === 'assets/andrew-meints-resume.pdf') ||
    sequence.some(el => /r.sum./i.test(el.text)), 'keyboard focus missed all résumé links', where);
  report.checks.push({...where, check:'keyboard', first, headerOrder, sequence});
};
const expectedVideoEmbeds = new Set([
  'https://www.youtube-nocookie.com/embed/4KROFte17G0',
  'https://www.youtube-nocookie.com/embed/2XNoPTdFNJ8',
]);

async function desktopHeadless(browser, options = {}) {
  const page = await browser.newPage(options);
  await page.context().route(url => expectedVideoEmbeds.has(url.href), route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Offline QA video fixture</title>',
    }));
  return page;
}

async function run() {
  let origin;
  if (useProductionServer) {
    const repo = path.resolve(process.env.PORTFOLIO_QA_REPO || '.');
    producedServer = spawn(process.env.PORTFOLIO_QA_PYTHON || 'python',
      ['-u','scripts/serve.py','--port','0','--base',prefix],{cwd:repo,windowsHide:true});
    producedServer.stderr.resume();
    const [banner] = await Promise.race([
      once(producedServer.stdout,'data'),
      once(producedServer,'exit').then(([status]) => {throw Error('preview server exited ' + status);})
    ]);
    const matched = /http:\/\/127\.0\.0\.1:\d+/.exec(banner.toString());
    if (!matched) throw Error('preview server failed to print loopback URL');
    origin = matched[0];
    report.server = 'production preview server';
  } else {
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
    origin = 'http://127.0.0.1:' + server.address().port;
    report.server = 'independent isolated loopback test server';
  }
  const browserType = engine === 'edge' || engine === 'chrome' ? playwright.chromium : playwright[engine];
  const executablePath = process.env.PORTFOLIO_QA_BROWSER;
  const systemChannel = {edge:'msedge', chrome:'chrome'}[engine];
  const browser = await browserType.launch({
    ...(executablePath ? {executablePath} : systemChannel ? {channel:systemChannel} : {}),
    ...(engine === 'edge' ? {chromiumSandbox:true} : {}),
    headless:true, timeout:15000
  });
  report.version = browser.version();
  report.outputHash = hash(fs.readFileSync(path.join(root, 'index.html')));
  try {
    const page = await desktopHeadless(browser, { viewport:{width:320,height:568}, reducedMotion:'reduce' });
    const pageErrors = [];
    const supersededResponsiveSources = new Set();
    page.on('pageerror', error => pageErrors.push(String(error)));
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().includes('favicon.ico'))
        pageErrors.push(message.text());
    });
    page.on('requestfailed', req => {
      const detail = req.failure()?.errorText;
      const canceled = new Set(['net::ERR_ABORTED', 'Load request cancelled', 'NS_BINDING_ABORTED']);
      if (canceled.has(detail) && req.resourceType() === 'image' && req.url().startsWith(origin + '/')) {
        supersededResponsiveSources.add(req.url());
      } else {
        pageErrors.push(req.url() + ' ' + detail);
      }
    });
    page.on('request', req => {
      const url = req.url();
      if (url.startsWith('http') && !url.startsWith(origin + '/') && !expectedVideoEmbeds.has(url)) {
        pageErrors.push('remote request ' + url);
      }
    });
    const titleSet = new Set();
    if (useProductionServer && prefix !== '/') {
      for (const restricted of ['/README.md','/scripts/build.py','/ReviewAssets/assets/andrew-meints-resume.pdf']) {
        const response = await page.request.get(origin + restricted);
        expectIt(response.status() === 404, 'preview server served a repository or staging path');
      }
    }
    let pdfHash;
    const pdfBytes = fs.readFileSync(path.join(root,'assets','andrew-meints-resume.pdf'));
    const pdfResponse = await page.request.get(origin + prefix + 'assets/andrew-meints-resume.pdf');
    pdfHash = hash(await pdfResponse.body());
    expectIt(pdfResponse.ok() && pdfResponse.headers()['content-type'] === 'application/pdf' &&
      pdfHash === hash(pdfBytes) && pdfBytes.subarray(0,5).toString() === '%PDF-', 'résumé response invalid');
    if (process.env.PORTFOLIO_QA_RESUME) {
      expectIt(pdfHash === hash(fs.readFileSync(process.env.PORTFOLIO_QA_RESUME)), 'résumé differs from supplied PDF');
    }
    for (const route of routes) {
      const name = nameFor(route);
      const url = origin + prefix + route;
      const status = await navigate(page, url);
      expectIt(status === (name === '404' ? 404 : 200), 'unexpected HTTP status', {route:name, status});
      const semantic = await page.evaluate(() => ({
        count:document.querySelectorAll('main h1').length,
        title:document.title, lang:document.documentElement.lang,
        description:document.querySelector('meta[name=description]')?.content,
        tel:document.querySelectorAll('a[href^="tel:"]').length,
        resume:[...document.querySelectorAll('header a, main a, footer a')].filter(a =>
          a.href.endsWith('/andrew-meints-resume.pdf')).map(a => ({
            href:a.href, download:a.hasAttribute('download'), label:a.textContent.trim(),
            isHeader:!!a.closest('header'), visible:!!a.getBoundingClientRect().width
          }))
      }));
      expectIt(semantic.count === 1 && semantic.lang === 'en' && semantic.description, 'missing unique main H1, lang, or description', {route:name, semantic});
      expectIt(!titleSet.has(semantic.title), 'duplicated page title', {route:name});
      titleSet.add(semantic.title);
      const contrast = await contrastAudit(page);
      expectIt(contrast.length === 0, 'computed text contrast falls below target', {route:name,contrast});
      expectIt(semantic.tel === 0, 'public tel link detected', {route:name});
      if (name !== '404') expectIt(semantic.resume.some(a => a.isHeader && !a.download && a.visible),
        'visible direct View Résumé missing from header', {route:name});
      expectIt(semantic.resume.every(a => a.href === origin + prefix + 'assets/andrew-meints-resume.pdf' &&
        a.download === /^Download/i.test(a.label)), 'résumé actions use unexpected target or download semantics', {route:name});
      if (route === '' || route === 'contact/' || route === routes.at(-2)) {
        const direct = await desktopHeadless(browser, {viewport:{width:320,height:568}});
        await direct.goto(url);
        const headerResume = direct.locator('header a[href$="andrew-meints-resume.pdf"]');
        if (await headerResume.count() === 1) {
          const [response] = await Promise.all([
            direct.waitForResponse(response => response.url() === origin + prefix + 'assets/andrew-meints-resume.pdf' &&
              response.request().isNavigationRequest()),
            headerResume.click({noWaitAfter:true})
          ]);
          expectIt(response.ok() && response.headers()['content-type'] === 'application/pdf' &&
            !response.headers()['content-disposition']?.includes('attachment'),
            'direct View Résumé click did not reach inline PDF response', {route:name});
        }
        await direct.close();
      }
      if (route === 'contact/') {
        const mail = page.locator('a[href="mailto:meints.4@osu.edu"]');
        expectIt(await mail.count() === 1 && (await mail.innerText()).includes('meints.4@osu.edu'),
          'selectable email link missing', {route:name});
        expectIt(await page.locator('main a[href="https://www.linkedin.com/in/andrew-meints/"]').count() === 1,
          'LinkedIn contact link missing', {route:name});
        const downloadLink = page.locator('main a[download]');
        if (await downloadLink.count() === 1) {
          const [download] = await Promise.all([page.waitForEvent('download'), downloadLink.click()]);
          const file = await download.path();
          expectIt(hash(fs.readFileSync(file)) === pdfHash, 'downloaded PDF differs from original', {route:name});
        } else expectIt(false, 'contact download link missing', {route:name});
      }
      for (const [width,height] of viewports) {
        await page.setViewportSize({width,height});
        const where = {route:name, width, height};
        for (const fault of await checkLayout(page)) expectIt(false, fault, where);
        if (screenshotWidths.has(width)) {
          await page.evaluate(async () => {
            await Promise.all([...document.images].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); }));
          });
          await page.screenshot({path:path.join(output, name + '-' + width + '.png'), fullPage:true});
          for (const fault of await checkLayout(page)) expectIt(false, fault, where);
        }
      }
      if (phase !== 'example') for (const [width,height] of sweep) {
        await page.setViewportSize({width,height});
        for (const fault of await checkLayout(page)) expectIt(false, fault, {route:name,width,height,check:'sweep'});
      }
      await page.setViewportSize({width:320,height:568});
      await navigate(page,url);
      await keyboard(page, {route:name,width:320});
      await page.setViewportSize({width:640,height:800});
      await page.addStyleTag({content:'html { font-size: 200% !important; }'});
      for (const fault of await checkLayout(page)) expectIt(false, fault, {route:name,width:640,check:'200% base text'});
      report.checks.push({route:name, check:'route and viewport matrix', status});
    }
    const jsOff = await desktopHeadless(browser, {javaScriptEnabled:false, viewport:{width:390,height:844}});
    for (const route of routes) {
      const name = nameFor(route);
      await jsOff.goto(origin + prefix + route);
      expectIt(await jsOff.locator('main h1').count() === 1, 'content missing without JavaScript', {route:name});
      if (name === '404') {
        const recovery = jsOff.getByRole('link', {name:'Home', exact:true}).first();
        expectIt(await recovery.count() > 0, '404 recovery link missing', {route:name});
        if (await recovery.count() > 0) {
          await recovery.click();
          expectIt(jsOff.url() === origin + prefix, '404 recovery sent browser away from home', {route:name});
        }
      } else {
        const resume = jsOff.locator('header a[href$="/andrew-meints-resume.pdf"], header a[href="assets/andrew-meints-resume.pdf"]');
        expectIt(await resume.count() === 1, 'header résumé unavailable without JavaScript', {route:name});
      }
    }
    report.checks.push({check:'JavaScript disabled and custom recovery', routes:routes.length});
    await jsOff.close();
    if (browserType === playwright.chromium) {
      const perf = await desktopHeadless(browser, {viewport:{width:390,height:844},isMobile:true,
        deviceScaleFactor:2, hasTouch:true, reducedMotion:'reduce'});
      const cdp = await perf.context().newCDPSession(perf);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
      await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,
        downloadThroughput:200000,uploadThroughput:94000,connectionType:'cellular4g'});
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
      await perf.addInitScript(() => {
        window.qaPerf = {lcp:0, cls:0};
        new PerformanceObserver(list => list.getEntries().forEach(entry => { window.qaPerf.lcp = entry.startTime; }))
          .observe({type:'largest-contentful-paint', buffered:true});
        const shifts = [];
        new PerformanceObserver(list => list.getEntries().forEach(entry => {
          if (entry.hadRecentInput) return;
          shifts.push(entry);
          for (let start = 0; start < shifts.length; start++) {
            let total = 0;
            for (let idx = start; idx < shifts.length; idx++) {
              if (shifts[idx].startTime - shifts[start].startTime >= 5000 ||
                (idx > start && shifts[idx].startTime - shifts[idx - 1].startTime >= 1000)) break;
              total += shifts[idx].value;
            }
            window.qaPerf.cls = Math.max(window.qaPerf.cls, total);
          }
        })).observe({type:'layout-shift', buffered:true});
      });
      for (const route of routes.filter(route => !route.startsWith('nonexistent'))) {
        await navigate(perf, origin + prefix + route);
        await perf.waitForTimeout(850);
        const measurements = await perf.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const res = performance.getEntriesByType('resource');
          return {...window.qaPerf, bytes:nav.transferSize + res.reduce((sum, entry) => sum + entry.transferSize, 0)};
        });
        report.performance.push({route:nameFor(route), ...measurements});
      }
      await perf.close();
    }
    report.browserMessages = [...new Set(pageErrors)].filter(message => !message.endsWith('404 (Not Found)'));
    report.recheckedResponsiveSources = [];
    for (const url of supersededResponsiveSources) {
      const response = await page.request.get(url);
      const contentType = response.headers()['content-type'];
      expectIt(response.ok() && contentType?.startsWith('image/'),
        'aborted responsive image failed independent HTTP recheck', {asset:new URL(url).pathname});
      report.recheckedResponsiveSources.push({asset:new URL(url).pathname,status:response.status()});
    }
    expectIt(report.browserMessages.length === 0, 'browser reported unexpected messages');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  report.infrastructureError = String(error?.stack || error);
}).finally(() => {
  server.close();
  if (producedServer) producedServer.kill();
  fs.writeFileSync(path.join(output,'audit.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify({version:report.version, routes:report.routeCount,
    failures:report.failures.length, performance: report.performance, infrastructureError:report.infrastructureError}, null, 2));
  process.exitCode = report.failures.length || report.infrastructureError ? 1 : 0;
});
