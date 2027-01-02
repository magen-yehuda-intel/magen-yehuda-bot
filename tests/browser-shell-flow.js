#!/usr/bin/env node
/* Drives the real dashboard like a person would, on phone and desktop sizes.
   LOCAL (default): this checkout's docs/ served at the public address, so the real 3D map accepts it.
   LIVE=1: the published site. Needs playwright-core and Chrome. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');

const SITE = 'https://magen-yehuda-intel.github.io/magen-yehuda-bot/';
const ROUTE = process.env.ROUTE || '';
const DOCS = path.join(__dirname, '..', 'docs');
const SHOTS = process.env.SHOTS;
const TYPES = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.json':'application/json', '.png':'image/png'};
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`✓ ${name}`); }
  catch (e) { failures++; console.log(`✗ ${name}\n    ${String(e.message).split('\n').slice(0, 6).join('\n    ')}`); }
}
async function open(browser, {width, height, touch = false, alerts, hash = '', permissions} = {}) {
  const context = await browser.newContext({viewport:{width, height}, hasTouch:touch, serviceWorkers:'block', permissions, geolocation:{latitude:32.08, longitude:34.78}});
  if (!process.env.LIVE) await context.route(SITE + '**', r => {
    const file = path.join(DOCS, new URL(r.request().url()).pathname.replace('/magen-yehuda-bot/', '') || 'index.html');
    return fs.existsSync(file) ? r.fulfill({status:200, contentType:TYPES[path.extname(file)] || 'text/plain', body:fs.readFileSync(file)}) : r.fulfill({status:404, body:''});
  });
  if (alerts) await context.route('**/api/{oref,oref/history,civil-notices}*', r => {
    const url = r.request().url(), now = Math.floor(Date.now() / 1000), cors = {'access-control-allow-origin':'*'};
    const body = url.includes('civil-notices') ? alerts.official && {source:'pikud-haoref-telegram', status:'available', checked_at:now, notices:alerts.official(now)}
      : url.includes('history') ? {alerts:(alerts.history || (() => []))(now)}
      : alerts.mirror && {alerts:alerts.mirror, cache_age_seconds:2, timestamp:new Date().toISOString()};
    return body ? r.fulfill({status:200, headers:cors, contentType:'application/json', body:JSON.stringify(body)}) : r.fulfill({status:503, headers:cors, body:''});
  });
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', e => page.problems.push(e.message));
  await page.goto(SITE + ROUTE + hash, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.querySelector('#oref-banner') && document.getElementById('oref-status').textContent !== 'Checking alerts…', null, {timeout:20000});
  return page;
}
const post = (kind, at, id) => ({kind, published_at:at, url:`https://t.me/PikudHaOref_all/${id}`});
const text = (page, sel) => page.locator(sel).innerText();
const nav = (page, name) => page.locator(`#app-nav [data-panel="${name}"]`);
const shot = (page, name) => SHOTS ? page.screenshot({path:path.join(SHOTS, `${name}.png`)}) : null;

function layout() {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight; };
  const name = e => (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 30);
  const box = e => e.getBoundingClientRect();
  const controls = [...document.querySelectorAll('button,a[href],select,input,summary')].filter(e => seen(e) && !e.closest('.leaflet-container'));
  const head = ['#brand h1', '#clock', '#time-zone', '#oref-official', '#oref-banner'].map(s => document.querySelector(s)).filter(seen);
  const hits = [];
  head.forEach((a, i) => head.slice(i + 1).forEach(b => { const p = box(a), q = box(b); if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) hits.push(`${name(a)} / ${name(b)}`); }));
  const words = [...document.querySelectorAll('body *')].filter(e => seen(e) && !e.closest('.leaflet-container') && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
  return {
    small: controls.filter(e => box(e).width < 43.5 || box(e).height < 43.5).map(name),
    outside: controls.filter(e => box(e).left < -1 || box(e).right > innerWidth + 1).map(name),
    hits, overflow: document.documentElement.scrollWidth - innerWidth,
    tinyText: words.filter(e => parseFloat(getComputedStyle(e).fontSize) < 12).map(name),
    cutSelects: [...document.querySelectorAll('select')].filter(seen).filter(s => {
      const cs = getComputedStyle(s), c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      return c.measureText(s.selectedOptions[0].textContent).width > s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 14;
    }).map(name),
    menuVisible: box(document.getElementById('app-nav')).bottom <= innerHeight + 1,
  };
}
const CLEAN = {small:[], outside:[], hits:[], overflow:0, tinyText:[], cutSelects:[], menuVisible:true};

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true});
  try {
    for (const [width, height] of [[320,568],[360,740],[390,780],[430,932],[768,1024],[1024,768],[1025,768],[1440,860]]) {
      await check(`${width}px: every screen fits, nothing overlaps, every control is at least 44px`, async () => {
        const page = await open(browser, {width, height, touch:width < 1025});
        for (const screen of ['map','alerts','feed','brief','sidebar']) {
          await nav(page, screen).click();
          await page.waitForTimeout(screen === 'brief' || screen === 'feed' ? 1500 : 250);
          assert.deepEqual(await page.evaluate(layout), CLEAN, screen);
          if (screen === 'sidebar') {
            for (const fold of await page.locator('#tab-layers details > summary').all()) await fold.click();
            assert.deepEqual(await page.evaluate(layout), CLEAN, 'layers, opened');
          }
        }
        assert.deepEqual(page.problems, []);
        await page.context().close();
      });
    }

    const phone = {width:390, height:780, touch:true};
    const siren = {cat:'1', title:'ירי רקטות וטילים', data:['תל אביב - מזרח', 'חיפה']};
    for (const [name, alerts, title, tone, pulse] of [
      ['active siren', {mirror:[siren], official:() => []}, /^Sirens active now$/, 'danger', true],
      ['official siren the mirror missed', {mirror:[], official:n => [post('siren', n - 130, 2), post('early', n - 200, 1)], history:n => [{ts:n - 120, cat:'1', title:siren.title, areas:siren.data}]}, /^Sirens reported 2 min ago$/, 'danger', false],
      ['early warning', {mirror:[], official:n => [post('early', n - 70, 1)]}, /^Early warning 1 min ago$/, 'warn', false],
      ['stand-down after a siren', {mirror:[], official:n => [post('ended', n - 10, 3), post('siren', n - 300, 2)]}, /^Sirens reported 5 min ago$/, 'danger', false],
      ['older alert', {mirror:[], official:n => [post('siren', n - 1200, 2)]}, /^Last alert 20 min ago$/, 'recent', false],
      ['quiet', {mirror:[], official:() => []}, /^No recent alerts seen here$/, 'quiet', false],
      ['one source down', {mirror:null, official:() => []}, /^Some alert sources are down$/, 'unknown', false],
      ['all sources down', {mirror:null, official:null}, /^Alert sources unavailable$/, 'unknown', false],
    ]) {
      await check(`status: ${name}`, async () => {
        const page = await open(browser, {...phone, alerts});
        await page.waitForFunction(src => new RegExp(src).test(document.getElementById('oref-status').textContent), title.source, {timeout:9000})
          .catch(async () => assert.fail(`showed "${await text(page, '#oref-status')}"`));
        const banner = page.locator('#oref-banner');
        assert.equal(await banner.getAttribute('data-tone'), tone);
        assert.equal(await page.locator('#oref-pulse').evaluate(e => getComputedStyle(e).animationName), pulse ? 'oref-alert-pulse' : 'none');
        assert.doesNotMatch(await banner.innerText(), /\bsafe\b|(?<!Not an )all[- ]clear/i);
        assert.deepEqual(await page.evaluate(layout), CLEAN);
        await shot(page, `state-${name.replace(/\W+/g, '-')}`);
        await banner.click();
        assert.equal(await page.locator('#alerts-panel').isVisible(), true);
        assert.equal(await page.locator('#alerts-panel a.primary').getAttribute('href'), 'https://t.me/PikudHaOref_all');
        await page.context().close();
      });
    }

    const page = await open(browser, {...phone, permissions:['geolocation']});
    await check('menu, Back, Escape and links all agree on the open screen', async () => {
      const current = () => page.locator('#app-nav [aria-current]').getAttribute('data-panel');
      await nav(page, 'feed').click(); assert.match(page.url(), /#news$/); assert.equal(await current(), 'feed');
      await nav(page, 'brief').click(); assert.equal(await page.locator('.panel.open').count(), 1); assert.match(page.url(), /#brief$/);
      await page.goBack(); await page.waitForFunction(() => !document.querySelector('.panel.open')); assert.equal(await current(), 'map');
      await nav(page, 'sidebar').click(); await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.panel.open')); assert.doesNotMatch(page.url(), /#/);
      const linked = await open(browser, {...phone, hash:'#news'});
      assert.equal(await linked.locator('#feed-panel').isVisible(), true); await linked.context().close();
    });
    await check('news: filter, search, expand, keep the reading position, show a place on the map', async () => {
      await nav(page, 'feed').click();
      await page.locator('#feed-time-bar [data-hours="48"]').click();
      await page.locator('.feed-item').nth(20).waitFor({state:'attached'});
      await page.locator('#feed-filter-toggle').click();
      await page.locator('#feed-cat-bar [data-cat="iran"]').click();
      assert.equal(await text(page, '#feed-filter-toggle'), 'Filter (1)');
      assert.equal(await page.evaluate(() => feedEvents.filter(e => MagenSettingsAudit.newsMatches(e)).every(e => e.side === 'iran')), true);
      await page.locator('#feed-cat-bar [data-cat="all"]').click();
      await page.locator('#feed-search').fill('zz-no-such-report'); assert.match(await text(page, '#feed-list'), /No reports match/);
      await page.locator('#feed-search').fill('');
      const more = page.getByRole('button', {name:'Read more'}).first(); await more.click();
      assert.equal(await page.locator('.feed-item.expanded').count(), 1);
      const kept = await page.evaluate(() => {
        const list = document.getElementById('feed-list'); list.scrollTop = 900;
        const top = list.getBoundingClientRect().top, row = [...list.children].find(r => r.getBoundingClientRect().bottom > top);
        const before = row.getBoundingClientRect().top, key = row.dataset.key;
        feedEvents = [{ts:Date.now()/1000 - 5, src:'Test', text:'A new report arrives while reading.', loc:'Tehran', lat:35.69, lon:51.39, link:''}, ...feedEvents]; renderFeed();
        return Math.abs([...list.children].find(r => r.dataset.key === key).getBoundingClientRect().top - before);
      });
      assert.ok(kept <= 1, `moved ${kept}px`);
      await page.evaluate(() => { document.getElementById('feed-list').scrollTop = 0; });
      const place = page.locator('.feed-actions button[aria-label^="Show "]').first(), label = (await place.innerText()).trim();
      await place.click();
      await page.waitForFunction(() => !document.querySelector('.panel.open'));
      assert.equal(await text(page, '#event-zone-unlock'), `${label} · Show whole map`);
      await page.locator('#event-zone-unlock').click(); assert.equal(await page.locator('#event-zone-unlock').isVisible(), false);
    });
    await check('no report is pinned or labelled without a real place', async () => {
      const pins = await page.evaluate(() => globe3dView(false).annotations.filter(a => a.type === 'pin'));
      const sources = await page.evaluate(() => [...new Set(feedEvents.map(e => e.src))]);
      assert.ok(pins.length > 0);
      assert.deepEqual(pins.filter(p => (p.latitude === 32 && p.longitude === 50) || sources.some(s => p.label.startsWith(s))), []);
    });
    await check('3D map: a real tap on a pin opens its report; the card closes', async () => {
      await page.waitForFunction(() => window._lastGlobeAck?.ok, null, {timeout:45000});
      const frame = page.frames().find(f => f.url().includes('aetherwatch'));
      await frame.locator('svg [role="button"]').first().waitFor({state:'attached', timeout:15000});
      await page.waitForTimeout(2500);
      const frameBox = await page.locator('#globe3d').boundingBox();
      const spots = await frame.evaluate(() => [...document.querySelectorAll('svg [role="button"]')].map(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }));
      await shot(page, 'phone-map');
      let opened = false;
      for (const [x, y] of spots.filter(([x, y]) => x > 30 && y > 30 && x < frameBox.width - 70 && y < frameBox.height - 150)) {
        await page.touchscreen.tap(frameBox.x + x, frameBox.y + y);
        opened = await page.locator('#news-pin-bubble').waitFor({timeout:1500}).then(() => true, () => false);
        if (opened) break;
      }
      assert.ok(opened, `no card after tapping ${spots.length} pins`);
      assert.match(await text(page, '#news-pin-bubble'), /Not independently verified/);
      assert.deepEqual(await page.evaluate(layout), CLEAN);
      await shot(page, 'phone-pin');
      await page.getByRole('button', {name:'Close report'}).click(); assert.equal(await page.locator('#news-pin-bubble').count(), 0);
    });
    await check('layers: a 2D-only choice says so, and 3D comes back', async () => {
      await nav(page, 'sidebar').click();
      await page.locator('#fire-mode').selectOption('4');
      assert.match(await text(page, '#map-setting-status'), /only on the 2D map/);
      assert.equal(await page.locator('#globe3d').isVisible(), false);
      await page.locator('#fire-mode').selectOption('0');
      const borders = page.locator('.sb-row[data-layer="borders"]'); await borders.click();
      assert.equal(await borders.getAttribute('aria-checked'), 'false'); await borders.click();
      await page.locator('[data-renderer="3d"]').click(); assert.equal(await page.locator('[data-renderer="3d"]').getAttribute('aria-pressed'), 'true');
      await nav(page, 'map').click(); assert.equal(await page.locator('#globe3d').isVisible(), true);
    });
    await check('my location moves the map', async () => {
      await page.getByRole('button', {name:'Show my location'}).click();
      await page.waitForFunction(() => /^Your location/.test(document.getElementById('event-zone-unlock').textContent), null, {timeout:8000});
      await page.locator('#event-zone-unlock').click();
    });
    await check('brief: Hebrew reads right to left and text size changes', async () => {
      await nav(page, 'brief').click(); await page.locator('#brief-content h3').first().waitFor();
      await page.locator('.brief-lang[data-lang="he"]').click();
      assert.equal(await page.locator('#brief-content').evaluate(e => getComputedStyle(e).direction), 'rtl');
      const size = () => page.locator('#brief-content').evaluate(e => parseFloat(getComputedStyle(e).fontSize)), before = await size();
      await page.locator('#brief-font-up').click(); assert.ok(await size() > before);
      assert.deepEqual(await page.evaluate(layout), CLEAN); await shot(page, 'phone-brief-he');
    });
    await check('time zone changes every time shown and is remembered', async () => {
      assert.ok((await page.locator('#time-zone option').allInnerTexts()).every(x => / time$/.test(x)), 'the menu must not read like a location');
      await page.locator('#time-zone').selectOption('Asia/Jerusalem'); await nav(page, 'feed').click();
      assert.match(await page.locator('.feed-item time').first().innerText(), /GMT\+[23]/);
      await page.reload({waitUntil:'domcontentloaded'}); assert.equal(await page.locator('#time-zone').inputValue(), 'Asia/Jerusalem');
    });
    await check('no script errors during the whole visit', async () => assert.deepEqual(page.problems, []));
    await page.context().close();

    for (const audit of ['browser-settings-audit.js', 'browser-news-bubbles.js', 'browser-render-recovery.js']) {
      await check(`page audit: ${audit}`, async () => {
        const p = await open(browser, {width:1440, height:860});
        await p.waitForFunction(() => window._lastGlobeAck?.ok && feedEvents.length, null, {timeout:45000});
        const result = await p.evaluate(fs.readFileSync(path.join(__dirname, audit), 'utf8'));
        assert.deepEqual(result.failures, []); assert.ok(result.total > 5); assert.deepEqual(p.problems, []);
        console.log(`    ${result.passed}/${result.total} checks`); await p.context().close();
      });
    }
    await check('reduced motion stops every animation', async () => {
      const calm = await open(browser, {...phone, alerts:{mirror:[siren], official:() => []}});
      await calm.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await calm.locator('#oref-pulse').evaluate(e => getComputedStyle(e).animationName), 'none'); await calm.context().close();
    });
    if (SHOTS) for (const [label, size] of [['phone', phone], ['desktop', {width:1440, height:860}]]) {
      const p = await open(browser, size);
      await p.waitForFunction(() => window._lastGlobeAck?.ok, null, {timeout:45000}).catch(() => {}); await p.waitForTimeout(5000);
      for (const s of ['map','alerts','feed','brief','sidebar']) { await nav(p, s).click(); await p.waitForTimeout(2200); await shot(p, `${label}-${s}`); }
      await p.context().close();
    }
  } finally { await browser.close(); }
  console.log(failures ? `\n${failures} failed` : '\nAll flows passed');
  process.exit(failures ? 1 : 0);
})();
