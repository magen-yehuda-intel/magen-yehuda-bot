const test = require('node:test');
const assert = require('node:assert/strict');
const {summarize, areasText} = require('../docs/alert-status.js');

const now = 1798852068;
const ok = {mirror: 'ok', official: 'ok', now};
const notice = (kind, age) => ({kind, published_at: now - age});

test('an empty mirror cannot hide a siren Home Front Command just reported', () => {
  // Observed 2027-01-02: mirror alert_count 0 while official post 36279 was 267 seconds old.
  const s = summarize({...ok, notices: [notice('siren', 267), notice('early', 371), notice('ended', 1206)],
    history: [{ts: now - 232, areas: ['תל אביב - מזרח', 'בת ים', 'חולון']}]});
  assert.equal(s.key, 'siren');
  assert.equal(s.tone, 'danger');
  assert.match(s.title, /^Sirens reported 3 min ago$/);
  assert.match(s.detail, /תל אביב - מזרח/);
  assert.match(s.detail, /\+1 areas/);
});

test('a live siren outranks everything else', () => {
  const s = summarize({...ok, live: [{kind: 'early', areas: []}, {kind: 'siren', areas: ['חיפה']}], notices: [notice('ended', 5)]});
  assert.equal(s.key, 'active');
  assert.match(s.detail, /חיפה/);
});

test('an early warning is never presented as a running siren', () => {
  assert.deepEqual(['key', 'tone'].map(k => summarize({...ok, live: [{kind: 'early'}]})[k]), ['early', 'warn']);
  assert.equal(summarize({...ok, notices: [notice('early', 60)]}).title, 'Early warning 1 min ago');
  const both = summarize({...ok, notices: [notice('siren', 240), notice('early', 60)]});
  assert.equal(both.key, 'siren');
  assert.match(both.detail, /newer early warning/);
});

test('a stand-down never clears the screen for everyone', () => {
  const s = summarize({...ok, notices: [notice('siren', 240), notice('ended', 30)]});
  assert.equal(s.tone, 'danger');
  assert.match(s.detail, /some areas only/);
  const alone = summarize({...ok, notices: [notice('ended', 30)]});
  assert.match(alone.detail, /Not an all-clear/);
});

test('quiet, ageing, missing and failed sources stay distinct and never say safe', () => {
  const states = {
    quiet: summarize(ok),
    recent: summarize({...ok, notices: [notice('siren', 900)]}),
    down: summarize({mirror: 'down', official: 'down', now}),
    partial: summarize({mirror: 'ok', official: 'down', now}),
    pending: summarize({now}),
  };
  for (const [key, s] of Object.entries(states)) {
    assert.equal(s.key, key);
    assert.notEqual(s.tone, 'danger');
    assert.doesNotMatch(`${s.title} ${s.detail}`, /\bsafe\b|(?<!Not an )all[- ]clear/i);
  }
  assert.equal(states.recent.title, 'Last alert 15 min ago');
});

test('a source outage does not hide a fresh report from the other source', () => {
  assert.equal(summarize({mirror: 'down', official: 'ok', notices: [notice('siren', 30)], now}).key, 'siren');
});

test('expired and future timestamps are ignored', () => {
  assert.equal(summarize({...ok, notices: [notice('siren', 1801), notice('siren', -500)]}).key, 'quiet');
  assert.equal(summarize({...ok, history: [{ts: NaN, areas: ['x']}]}).key, 'quiet');
});

test('Hebrew area names are isolated inside English text', () => {
  assert.equal(areasText(['חיפה']), '\u2068חיפה\u2069');
  assert.equal(areasText([]), '');
});

test('a wide attack is described by count and region, not two arbitrary towns', () => {
  const areas = ['חיפה', 'עכו', 'תל אביב - מזרח'];
  const wide = summarize({...ok, region: () => 'North, Center', history: [{ts: now - 60, areas}]});
  assert.equal(wide.detail, '3 areas, including North, Center');
  assert.match(summarize({...ok, region: () => '', history: [{ts: now - 60, areas}]}).detail, /חיפה/);
  assert.match(summarize({...ok, region: () => 'North', history: [{ts: now - 60, areas: ['חיפה']}]}).detail, /חיפה/);
});

test('an earthquake or infiltration is never called a siren', () => {
  const quake = summarize({...ok, live: [{kind: 'quake', areas: ['אילת']}]});
  assert.deepEqual([quake.key, quake.tone, quake.title, quake.live], ['quake', 'danger', 'Earthquake alert now', true]);
  const posted = summarize({...ok, notices: [notice('infiltration', 120)]});
  assert.deepEqual([posted.key, posted.title], ['infiltration', 'Infiltration alert 2 min ago']);
  const stored = summarize({...ok, other: [{ts: now - 60, areas: ['תקוע'], kind: 'infiltration'}]});
  assert.match(stored.detail, /תקוע/);
  for (const s of [quake, posted, stored]) assert.doesNotMatch(s.title + s.detail, /siren/i);
  assert.equal(summarize({...ok, notices: [notice('quake', 900)]}).title, 'Last alert 15 min ago');
});

test('when both happen, the running or newer one leads and the other is still named', () => {
  const running = summarize({...ok, live: [{kind: 'siren', areas: ['חיפה']}, {kind: 'quake', areas: []}]});
  assert.equal(running.key, 'active'); assert.match(running.detail, /Earthquake alert now/);
  const newer = summarize({...ok, notices: [notice('quake', 60), notice('siren', 240)]});
  assert.equal(newer.key, 'quake'); assert.match(newer.detail, /Sirens reported 4 min ago/);
  const older = summarize({...ok, notices: [notice('siren', 60), notice('infiltration', 240)]});
  assert.equal(older.key, 'siren'); assert.match(older.detail, /Infiltration alert 4 min ago/);
  assert.match(summarize({...ok, notices: [notice('infiltration', 240), notice('ended', 30)]}).detail, /some areas only/);
});
