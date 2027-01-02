const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const desk = require('../docs/news-desk.js');
const markup = readFileSync(join(__dirname,'../docs/index.html'),'utf8');
const helpers = markup.match(/<script id="news-time-helpers">([\s\S]*?)<\/script>/)?.[1];
assert.ok(helpers, 'the served dashboard must provide its standalone time helpers');
const time = runInNewContext(`${helpers}\nMagenNewsTime`,{Intl});
const now = 1798837760 * 1000;
const ts = now / 1000 - 10;
const story = {ts,src:'Axios',text:'Iran announces regional talks for Sunday',link:'https://www.axios.com/2027/01/01/article',topic:'diplomacy',kind:'reported'};
const snapshot = {generated_at:new Date(now-1000).toISOString(), articles:[story]};

test('New York is the default, with explicit Israel and device preferences', () => {
  for (const input of [null,undefined,'','toString','Asia/Tokyo']) {
    assert.equal(time.newsTimeZone(input),'America/New_York');
  }
  assert.equal(time.newsTimeZone('Asia/Jerusalem'),'Asia/Jerusalem');
  assert.equal(time.newsTimeZone('device'),'device');
  assert.equal(time.newsTimeFormatter('device','en-US','brief').resolvedOptions().timeZone,
    new Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test('pinned time zones account for midnight and each region’s daylight saving dates', () => {
  const values = (zone,iso) => Object.fromEntries(time.newsTimeFormatter(zone,'en-GB','brief')
    .formatToParts(new Date(iso)).map(({type,value})=>[type,value]));
  for (const [iso, ny, il] of [
    ['2027-01-01T22:10:12Z',[1,'17','GMT-5'],[2,'00','GMT+2']],
    ['2027-03-19T22:10:12Z',[19,'18','GMT-4'],[20,'00','GMT+2']],
    ['2027-07-01T22:10:12Z',[1,'18','GMT-4'],[2,'01','GMT+3']],
  ]) {
    for (const [zone,expected] of [['America/New_York',ny],['Asia/Jerusalem',il]]) {
      const p=values(zone,iso);
      assert.deepEqual([Number(p.day),p.hour,p.timeZoneName],expected);
    }
  }
});

test('the feed and clock format midnight as 00 with a zone, independent of language', () => {
  const ms=Date.parse('2027-01-01T22:10:12Z');
  const zone='Asia/Jerusalem';
  assert.match(time.newsTimeFormatter(zone,'en-US','short').format(ms),/^00:10 GMT\+2$/);
  assert.match(time.newsTimeFormatter(zone,'en-US','clock').format(ms),/^00:10:12 GMT\+2$/);
  const he=time.newsTimeFormatter(zone,'he-IL','brief');
  assert.equal(he.resolvedOptions().locale,'he-IL');
  assert.equal(he.resolvedOptions().timeZone,zone);
});

test('dedup retains link and original live object data', () => {
  const {events, mode} = desk.selectFeed({events:[{...story,link:'',loc:'Iran'}]},snapshot,now);
  assert.equal(mode,'live'); assert.equal(events.length,1);
  assert.equal(events[0].loc,'Iran'); assert.equal(events[0].link,story.link);
});
test('uses recent snapshot only as a labelled fallback', () => {
  assert.equal(desk.selectFeed(null,snapshot,now).mode,'snapshot');
  const stale = {...snapshot,generated_at:new Date(now-3*3600000).toISOString()};
  assert.equal(desk.selectFeed(null,stale,now).mode,'unavailable');
  assert.equal(desk.selectFeed({events:[]},null,now).mode,'empty');
});
test('sensor-only live response cannot disguise the news backup', () => {
  const sensor={...story,src:'USGS',type:'seismic',text:'Earthquake detected in Iran'};
  const result=desk.selectFeed({events:[sensor]},snapshot,now);
  assert.equal(result.mode,'snapshot');
  assert.deepEqual(result.events.map(event=>event.src),['Axios']);
});
test('a narrow view cannot label snapshot-only headlines as live', () => {
  const oldLive={...story, text:'Iran peace talks began three hours ago',ts:ts-3*3600};
  const mixed=desk.selectFeed({events:[oldLive]},snapshot,now);
  const recent=mixed.events.filter(e=>now-e.ts*1000 < 2*3600000);
  assert.equal(mixed.mode,'live');
  assert.equal(recent[0].feedOrigin,'snapshot');
  assert.equal(desk.feedModeForView(recent,mixed.mode),'snapshot');
  assert.equal(desk.feedModeForView(mixed.events,mixed.mode),'live');
});
test('stale content is not revived by recent fetch or generation time', () => {
  const old = { ...story, ts: ts-49*3600 };
  assert.equal(desk.selectFeed({events:[old]}, null, now).events.length,0);
  assert.equal(desk.viewAnalysis({...snapshot,articles:[old]},48,now).length,0);
});
test('analysis groups real stories by topic and obeys selected time window', () => {
  const extra = {...story,ts:ts-3*3600,topic:'shipping',text:'Shipping disruptions in Hormuz'};
  assert.equal(desk.viewAnalysis({...snapshot,articles:[story,extra]},2,now).length,1);
  assert.deepEqual(desk.viewAnalysis({...snapshot,articles:[story,extra]},6,now).map(x=>x.topic), ['diplomacy','shipping']);
});
test('rejects unsafe source URLs', () => {
  for (const invalid of ['javascript:alert(1)','https://user:secret@sample.com/','https://']) assert.equal(desk.sourceLink(invalid),'');
  assert.equal(desk.sourceLink(story.link),story.link);
});
test('generated brief is exposed only for a current snapshot with cited in-window articles', () => {
  const source={src:'Axios',ts:story.ts,link:story.link};
  const good={en:'Axios reports regional talks on Iran.',he:'אקסיוס מדווח על שיחות אזוריות בנושא איראן.',refs:[source]};
  const bad={...good,refs:[{...source,link:'https://www.axios.com/not-in-snapshot'}]};
  const data={...snapshot,briefs:{'2':{mode:'generated',notes:[good,bad]}}};
  const view=desk.viewBrief(data,2,now);
  assert.equal(view.mode,'generated');
  assert.deepEqual(view.notes,[good]);
  assert.equal(desk.viewBrief(data,2,now+3*3600000),null);
  assert.equal(desk.viewBrief(data,0.5,now),null);
});
test('change lead resolves only current article references after the actual prior brief', () => {
  const since=new Date(now-3600000).toISOString();
  const delta={status:'changed',since,items:[{link:story.link,src:'Axios',ts:story.ts}]};
  const data={...snapshot,changes:delta};
  assert.equal(desk.viewChanges(data,now).items[0].text,story.text);
  assert.equal(desk.viewChanges(data,now+3*3600000),null);
  assert.equal(desk.viewChanges({...data,changes:{...delta,since:data.generated_at}},now).status,'unavailable');
  assert.equal(desk.viewChanges({...data,changes:{...delta,items:[{...delta.items[0],link:'https://www.axios.com/invented'}]}},now).status,'unavailable');
  assert.equal(desk.viewChanges({...data,changes:{status:'unchanged',since,items:[]}},now).status,'unchanged');
  assert.equal(desk.viewChanges({...data,changes:{status:'partial',since,items:[]}},now).status,'partial');
});
