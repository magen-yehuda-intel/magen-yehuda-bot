#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {summarize} = require('../docs/alert-status.js');

const root = path.join(__dirname, '..');
const pages = ['index.html', 'centcom.html'].map(name => ({
  name,
  source: fs.readFileSync(path.join(root, 'docs', name), 'utf8'),
}));
const hormuz = fs.readFileSync(path.join(root, 'docs', 'hormuz.html'), 'utf8');

function extractFunction(source, name, context = {}) {
  const match = source.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(match, `Expected function ${name}`);
  return vm.runInNewContext(`(${match[0]})`, context);
}

function test(name, fn) {
  fn();
  console.log(`✓ ${name}`);
}

for (const page of pages) {
  test(`${page.name}: starts with unknown alert state`, () => {
    assert.match(page.source, /id="oref-status">Checking alerts…</);
    assert.match(page.source, /id="oref-banner" data-tone="unknown"/);
    assert.doesNotMatch(page.source, /initTrumpPauseCountdown|PAUSE EXPIRED|STRIKE PAUSE|✅ All Clear/);
    assert.match(page.source, /Alert status unavailable — follow official instructions/);
    assert.match(page.source, /Static force and energy inventory — data as of March 8, 2026/);
  });

  test(`${page.name}: distinguishes the official early warning from a running siren`, () => {
    // Actual Home Front Command wording, 2027-01-02 01:18 Israel time, post 36089.
    const early = {cat:'10',title:'התקרבו למרחב מוגן',
      desc:'בדקות הקרובות צפויות להתקבל התרעות באזורך. עליך לשפר את מיקומך למיגון המיטבי בקרבתך. במקרה של קבלת התרעה, יש להיכנס למרחב המוגן ולשהות בו עד לקבלת הנחיה מפורשת.',data:['Example area']};
    const siren = {cat:'0',title:'ירי רקטות וטילים',desc:'היכנסו למרחב המוגן',data:['Other example area']};
    const ended = {cat:10,title:'האירוע הסתיים',desc:'ניתן לצאת מהמרחב המוגן',data:['Example area']};
    const category = extractFunction(page.source, 'orefNoticeKind');
    assert.equal(category(early),'early');
    assert.equal(category({...early,cat:10}),'early');
    assert.equal(category({...early,title:'עדכון: ניתן לצאת מהמרחב המוגן'}),'early');
    assert.equal(category(siren),'siren');
    assert.equal(category({cat:'2',title:'חדירת מחבלים'}),'infiltration');
    assert.equal(category({cat:'3',title:'רעידת אדמה'}),'quake');
    assert.equal(category({cat:'5',title:'חדירת כלי טיס עוין'}),'siren');
    assert.equal(category(ended),'standdown');
    assert.equal(category({cat:10,title:'פיקוד העורף',desc:'יש לפעול לפי ההנחיות'}),'notice');
    assert.equal(category({cat:10,title:'פיקוד העורף',desc:'בדקות הקרובות לא צפויות להתקבל התרעות'}),'notice');
    assert.equal(category({cat:10,title:'התרעה מקדימה בוטלה'}),'notice');
    assert.equal(category({cat:10,title:'התרעה מקדימה',desc:'בוטלה ההתרעה המקדימה'}),'notice');
    assert.equal(category({cat:10,title:early.title,desc:'יש לפעול לפי ההנחיות'}),'notice');
    assert.equal(category({cat:10,title:early.desc,desc:'בוטלה ההתרעה המקדימה'}),'notice');
    assert.equal(category({cat:101,title:'תרגיל'}),'notice');
    const now = Date.now()/1000;
    const show = (...rows) => summarize({mirror:'ok',official:'ok',now,live:rows.map(r=>({kind:category(r),areas:r.data||[]}))});
    assert.equal(show(early).key,'early');
    assert.equal(show(siren,early).key,'active');
    assert.equal(show(ended).key,'quiet');
    assert.match(show(ended).detail,/Not an all-clear/);
    assert.doesNotMatch(page.source,/href="https:\/\/t\.me\/PikudHaOref_all/,'readers stay on Magen');
  });

  test(`${page.name}: rejects stale or unknown alert snapshots`, () => {
    const isFresh = extractFunction(page.source, 'orefDataIsFresh');
    const now = Date.now();
    assert.equal(isFresh({alerts: [], cache_age_seconds: 10}, now), true);
    assert.equal(isFresh({alerts: [], cache_age_seconds: 121}, now), false);
    assert.equal(isFresh({alerts: [], cache_age_seconds: null}, now), false);
    assert.equal(isFresh({alerts: [], timestamp: new Date(now-300000).toISOString()}, now), true);
    assert.equal(isFresh({alerts: [], timestamp: new Date(now-400000).toISOString()}, now), false);
    assert.equal(isFresh({alerts: []}, now), false);
  });

  test(`${page.name}: official notices survive an empty mirror without declaring local clearance`, () => {
    const parse = extractFunction(page.source, 'normalizeCivilNotices');
    const now = Date.UTC(2027,0,2,0,30,0)/1000;
    const header = {source:'pikud-haoref-telegram',status:'available',checked_at:now-2};
    const row = (kind, ts, n) => ({kind,published_at:ts,url:`https://t.me/PikudHaOref_all/${n}`});
    const history = [row('ended',now-20,1),row('siren',now-60,2),row('early',now-120,3)];
    const d = parse({...header,notices:[...history,row('siren',now-70,4),row('ended',now+1,5),row('siren',now-1801,6),
      {...row('early',now-10,7),url:'https://t.me.evil.example/PikudHaOref_all/7'}]},now);
    assert.equal(d.status,'available');
    assert.deepEqual(Array.from(d.notices,r=>r.url), history.map(r=>r.url));
    for (const checked_at of [null,now-36,now+1]) assert.equal(parse({...header,checked_at,notices:history},now).status,'unavailable');
    assert.equal(parse({...header,checked_at:now-35,notices:history},now+0.1).status,'unavailable');
    assert.equal(parse({...header,notices:[]},now).notices.length,0);
    assert.equal(parse({...header,status:'unavailable',notices:history},now).notices.length,0);
    assert.match(page.source,/id="official-notice-list"/);
    assert.match(page.source,/fetch\(`\$\{MAGEN_API_URL\}\/api\/civil-notices`/);
    assert.match(page.source,/does not apply to every area/);
    assert.match(page.source,/addEventListener\('visibilitychange',\s*resumeCivilNotices/);
    assert.match(page.source,/addEventListener\('pageshow',\s*resumeCivilNotices/);
  });

  test(`${page.name}: uses a non-directional civilian siren pulse, not inferred flight paths`, () => {
    assert.match(page.source, /id="oref-pulse"[^>]*aria-hidden="true"/);
    assert.match(page.source, /#oref-banner\.alert-active #oref-pulse[^{]*\{[^}]*animation:oref-alert-pulse/);
    assert.match(page.source, /prefers-reduced-motion: reduce/);
    assert.match(page.source, /Rocket paths are not tracked/);
    assert.doesNotMatch(page.source, /renderMissileArcs|fetchLiveEvents|live-events\.json|toggleMissileAnims|_embeddedRaw|_testSirenMode/);
    const controls = fs.readFileSync(path.join(root,'docs','dashboard-controls.js'),'utf8');
    assert.doesNotMatch(controls,/renderMissileArcs|toggleMissileAnims|_missileMode/);
  });
}

test('Hormuz page clearly marks historical data and narrative as archived', () => {
  assert.match(hormuz, /<title>Hormuz Crisis Tracker — Archived Historical Dashboard<\/title>/);
  assert.match(hormuz, /ARCHIVED — historical page \(archive marker: March 26, 2026\); dated entries through March 30\. Not current status/);
  assert.match(hormuz, /Archived Situation Report — Mar 30, 2026/);
  assert.match(hormuz, /Archived Headlines \(through Mar 30, 2026\)/);
  assert.match(hormuz, /Archived AIS Monitoring Zones — Historical Vessel Density/);
  assert.match(hormuz, /Facility statuses last verified March 7, 2026; historical, not current/);
  assert.doesNotMatch(hormuz, /Live Situation Report|Latest Headlines|Live Vessel Density|content: `Current:/);
});

test('all inline JavaScript in affected pages parses', () => {
  const files = [...pages, { name: 'hormuz.html', source: hormuz }];
  let scripts = 0;
  for (const file of files) {
    const tags = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    for (const match of file.source.matchAll(tags)) {
      const [, attrs, body] = match;
      if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
      const type = attrs.match(/\btype=["']([^"']+)["']/i)?.[1];
      if (type && !/(?:java|ecma)script/i.test(type)) continue;
      new vm.Script(body, { filename: `${file.name} inline script` });
      scripts++;
    }
  }
  assert.ok(scripts > 0, 'Expected inline scripts to check');
  console.log(`  parsed ${scripts} inline scripts`);
});
