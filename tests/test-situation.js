const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../docs/situation.js');
const now = 1_800_000_000;
const report = (min, src, text, loc = '', extra = {}) => ({ts:now - min * 60, src, text, loc, ...extra});

test('places land in the right area; no place stays unknown', () => {
  assert.equal(M.areaOf({loc:'Kuwait', lat:29.3, lon:47.5}), 'gulf');
  assert.equal(M.areaOf({loc:'Gaza'}), 'israel');
  assert.equal(M.areaOf({loc:'Qazvin', lat:36.27, lon:50}), 'iran');
  assert.equal(M.areaOf({loc:'Diego Garcia', lat:-7.32, lon:72.42}), 'other');
  assert.equal(M.areaOf({loc:'', lat:32, lon:50}), null);
});

test('the same event from several channels becomes one story and keeps every report', () => {
  const rows = [
    report(26, 'liveuamap', 'The Saudi Ministry of Defense announces interception of five ballistic missiles heading toward Al-Kharj governorate', 'Al-Kharj'),
    report(40, 'TASS', 'Saudi Ministry of Defense announces interception of five missiles toward Al-Kharj', 'Al-Kharj'),
    report(41, 'TassAgency_en', 'Saudi Ministry of Defense announces interception of five missiles toward Al-Kharj', 'Al-Kharj'),
    report(50, 'warmonitors', 'Power outage across several districts of Tehran after explosions', 'Tehran'),
  ];
  const out = M.stories(rows);
  assert.equal(out.length, 2);
  assert.equal(out[0].events.length, 3);
  assert.equal(out[0].sources.length, 2, 'two TASS accounts are one source');
  assert.equal(out.flatMap(s => s.events).length, rows.length, 'no report is lost');
});

test('a report is never folded under one about another place or with the opposite instruction', () => {
  const apart = (a, b, locA = 'Israel', locB = locA) => assert.equal(M.stories([report(1, 'a', a, locA), report(2, 'b', b, locB)]).length, 2, `${a} / ${b}`);
  apart('Sirens sounding in Tel Aviv, residents should follow official instructions', 'Sirens sounding in Beersheba, residents should follow official instructions', 'Tel Aviv', 'Beersheba');
  apart('Residents of northern Israel may leave shelters, Home Front Command update', 'Residents of southern Israel must enter shelters, Home Front Command update');
  apart('Residents of Israel may leave shelters, Home Front Command update', 'Residents of northern Israel may leave shelters, Home Front Command update');
  apart('Home Front Command: sirens are not sounding across the country tonight', 'Home Front Command: sirens are sounding across the country tonight');
  apart('פיקוד העורף: תושבי הצפון רשאים לצאת מהמרחבים המוגנים', 'פיקוד העורף: תושבי הצפון נדרשים להיכנס למרחבים המוגנים');
});

test('a half hour after the last siren read is not known, unless a siren is known in it', () => {
  const t = M.timeline({events:[], sirens:[{ts:now - 600}, {ts:now - 9000}], now, sirensAt:now - 7200});
  assert.equal(t.bins.at(-1).sirens, 1);
  assert.equal(t.bins.at(-2).sirens, null);
  assert.equal(t.bins.at(-6).sirens, 1);
  assert.equal(t.bins[0].sirens, 0);
});

test("Iran's southern coast and islands are not the Gulf states", () => {
  for (const [loc, lat, lon] of [['Bandar Lengeh', 26.56, 54.88], ['Lavan Island', 26.8, 53.36], ['Sirri Island', 25.91, 54.54]]) assert.equal(M.areaOf({loc, lat, lon}), 'iran', loc);
});

test('similar words far apart in time or place stay separate', () => {
  const text = 'Large explosions heard near the military airport, power outage follows';
  assert.equal(M.stories([report(5, 'a', text, 'Tehran'), report(600, 'b', text, 'Tehran')]).length, 2);
  assert.equal(M.stories([report(5, 'a', text, 'Tehran'), report(9, 'b', text, 'Beirut')]).length, 2);
  assert.equal(M.stories([report(5, 'a', 'Sirens now', 'Israel'), report(6, 'b', 'Sirens now', 'Israel')]).length, 2);
});

test('the timeline separates "none" from "not known"', () => {
  const t = M.timeline({events:[report(10, 'a', 'x')], sirens:null, now});
  assert.equal(t.bins.length, 48);
  assert.equal(t.bins.at(-1).reports, 1);
  assert.equal(t.bins[0].reports, 0);
  assert.equal(t.bins[0].sirens, null);
});

test('areas follow the chosen moment and never show what came later', () => {
  const events = [report(5, 'a', 'x', 'Kuwait'), report(200, 'a', 'y', 'Kuwait'), report(190, 'b', 'z', '')];
  const sirens = [{ts:now - 600}, {ts:now - 11000}];
  const live = M.areas({events, sirens, at:now}), past = M.areas({events, sirens, at:now - 180 * 60});
  const get = (r, id) => r.list.find(a => a.area.id === id);
  assert.deepEqual([get(live, 'gulf').recent, get(live, 'gulf').before], [1, 1]);
  assert.deepEqual([get(past, 'gulf').recent, get(past, 'gulf').latest, past.noPlace], [1, now - 12000, 1]);
  assert.deepEqual([get(live, 'israel').sirens, get(past, 'israel').sirens], [1, 1]);
  assert.equal(get(live, 'iran').sirens, undefined, 'siren data covers Israel only');
  assert.equal(M.areas({events:null, sirens:null, at:now}).list[0].recent, null);
});

test('adverts are removed and the report is kept', () => {
  assert.equal(M.cleanText('Explosions in Jask  💧 Rainbet.com the #1 Casino'), 'Explosions in Jask');
  assert.equal(M.cleanText('Explosions in Jask'), 'Explosions in Jask');
});
