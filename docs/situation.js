/* Timeline, areas and stories. Pure: no page access, shared by the website and Node tests.
   Counts are reports seen, never a measure of danger. null means "not known", which is different from 0. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MagenSituation = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const HOUR = 3600;
  const AREAS = [
    {id:'israel', name:'Israel', note:'With Gaza and the West Bank', lat:31.6, lon:35, altitude:700000, box:[29.4,33.3,34.2,35.7],
      places:['Israel','Tel Aviv','Jerusalem','Haifa','Beersheba','Eilat','Ashdod','Ashkelon','Netanya','Dimona','Galilee','Golan','Metula','Nahariya','Kiryat Shmona','Gaza','West Bank']},
    {id:'lebanon', name:'Lebanon', note:'', lat:33.9, lon:35.8, altitude:450000, box:[33.05,34.7,35.1,36.6], places:['Lebanon','Beirut']},
    {id:'iraq-syria', name:'Iraq and Syria', note:'With Jordan', lat:33.8, lon:41.5, altitude:1500000, box:[29.2,37.35,35.7,46],
      places:['Iraq','Baghdad','Basra','Erbil','Syria','Damascus','Aleppo','Jordan','Amman']},
    {id:'gulf', name:'The Gulf', note:'Saudi Arabia, UAE, Qatar, Kuwait, Bahrain, Oman', lat:25.8, lon:50.5, altitude:1700000, box:[16.5,26.9,46,56.4],
      places:['Saudi Arabia','Riyadh','Al-Kharj','Abqaiq','Jubail','Dammam','Ras Tanura','Dhahran','United Arab Emirates','Abu Dhabi','Dubai','Fujairah','Jebel Ali','Al Dhafra, UAE',
        'Qatar','Doha','Ras Laffan','Al Udeid, Qatar','Kuwait','Bahrain','Manama','Oman','Strait of Hormuz']},
    {id:'red-sea', name:'Yemen and Red Sea', note:'', lat:17, lon:42.5, altitude:1700000, box:[12,24.5,36,46], places:['Yemen',"Sana'a",'Hodeidah','Red Sea','Yanbu','Jeddah']},
    // Iran's southern coast and islands lie inside the Gulf box, so they are named here.
    {id:'iran', name:'Iran', note:'', lat:32.4, lon:53.7, altitude:2200000, box:[25,39.8,44,63.4],
      places:['Iran','Caspian Sea/Iran','Bandar Lengeh','Lavan Island','Sirri Island','Qeshm Island','Bandar Abbas','Jask']},
    {id:'other', name:'Elsewhere', note:'Places outside these areas', lat:30.5, lon:47, altitude:3800000, box:null, places:[]},
  ];
  const BY_PLACE = new Map(AREAS.flatMap(a => a.places.map(p => [p.toLowerCase(), a.id])));
  const PUBLISHERS = {tassagency_en:'tass', '@idf':'idf', idfofficial:'idf'};

  const placeOf = e => String(e?.loc || e?.location || '').trim();
  function areaOf(e) {
    const place = placeOf(e);
    if (!place) return null;
    const known = BY_PLACE.get(place.toLowerCase());
    if (known) return known;
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon)) return 'other';
    return AREAS.find(a => a.box && e.lat >= a.box[0] && e.lat <= a.box[1] && e.lon >= a.box[2] && e.lon <= a.box[3])?.id || 'other';
  }
  function publisher(src) { const key = String(src || '').trim().toLowerCase(); return PUBLISHERS[key] || key; }
  // One channel appends a casino advert to its posts. The report itself is kept word for word.
  function cleanText(text) { return String(text || '').replace(/\s*(?:💧\s*)?\bRainbet\.com[\s\S]*$/iu, '').trim() || String(text || ''); }

  const COMMON = new Set(('that this with from have been will they their about after according said says over into more than were what when which also amid against between ' +
    'reports report reported breaking news source sources israel israeli iran iranian united states american').split(' '));
  function words(text) {
    const plain = text.replace(/https?:\/\/\S+|@\w+/g, ' ');
    return new Set((plain.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]{3,}/gu) || []).filter(w => !COMMON.has(w)));
  }

  // Near-identical sentences can say opposite things: north or south, enter or leave, is or is not.
  const SIDES = /\b(north|south|(?<!middle )east|west(?! bank)|cent(?:er|re|ral))(?:ern)?\b(?! command)|(צפון|דרום|מזרח|מערב|מרכז)/gu;
  const ENTER = /\b(?:enter|stay|remain|shelter in place|take cover)\b|להיכנס|היכנסו|להישאר|הישארו|לשהות/u;
  const LEAVE = /\b(?:leave|exit|lifted|all clear|ended|is over)\b|לצאת|הסתיים|לחזור לשגרה/u;
  const NOT = /\b(?:not|no|never|den(?:y|ies|ied)|false|untrue)\b|n['’]t\b|(?:^|\s)(?:לא|אין|טרם|מכחיש)/u;
  function meaning(text) {
    const sides = [...new Set([...text.matchAll(SIDES)].map(m => (m[1] || m[2]).slice(0, 4)))].sort().join();
    return {sides, order:(ENTER.test(text) ? 'enter' : '') + (LEAVE.test(text) ? 'leave' : ''), not:NOT.test(text)};
  }
  function differ(a, b) {
    if (a.order !== b.order || a.not !== b.not) return true;
    return a.order ? a.sides !== b.sides : !!(a.sides && b.sides && a.sides !== b.sides);
  }

  /* A report joins a story only if it names the same place, says the same kind of thing, and shares several words
     with the story's first report, two of them uncommon. A wrong group hides a report, so weak matches stay apart. */
  function stories(events, {maxGap = 1.5 * HOUR} = {}) {
    const rows = [...(events || [])].sort((a, b) => b.ts - a.ts).map(e => {
      const text = cleanText(e.text).toLowerCase();
      return {e, w:words(text), place:placeOf(e), says:meaning(text)};
    });
    const seen = new Map();
    for (const {w} of rows) for (const word of w) seen.set(word, (seen.get(word) || 0) + 1);
    const rareLimit = Math.max(6, rows.length * 0.03), groups = [];
    let first = 0;  // groups are newest first, so the ones too old to match are all at the front
    for (const row of rows) {
      while (first < groups.length && groups[first].head.e.ts - row.e.ts > maxGap) first++;
      let best = null;
      if (row.w.size >= 4) for (let i = first; i < groups.length; i++) {
        const head = groups[i].head;
        if (head.w.size < 4 || (head.place && row.place && head.place !== row.place) || differ(head.says, row.says)) continue;
        let shared = 0, rare = 0;
        for (const word of row.w) if (head.w.has(word)) { shared++; if (seen.get(word) <= rareLimit) rare++; }
        const score = shared / Math.min(row.w.size, head.w.size);
        if (shared >= 4 && rare >= 2 && score >= 0.5 && (!best || score > best.score)) best = {group:groups[i], score};
      }
      if (best) best.group.events.push(row.e);
      else groups.push({head:row, events:[row.e]});
    }
    return groups.map(g => {
      const sources = new Map(g.events.map(e => [publisher(e.src || e.source), e.src || e.source || 'Unknown source']));
      const placed = g.events.find(placeOf);
      return {lead:g.events[0], events:g.events, ts:g.events[0].ts, sources:[...sources.values()], area:placed ? areaOf(placed) : null};
    });
  }

  const before = (rows, at) => rows == null ? null : rows.filter(r => r.ts <= at);
  const count = (rows, from, to) => rows == null ? null : rows.filter(r => r.ts > from && r.ts <= to).length;

  // null marks a half hour we cannot speak for: before the loaded list begins (…From) or after the last siren read (sirensAt).
  function timeline({events, sirens, now, eventsFrom = 0, sirensFrom = 0, sirensAt = Infinity, hours = 24, step = HOUR / 2}) {
    const bins = [];
    for (let end = now - hours * HOUR + step; end <= now + 1; end += step) {
      const start = end - step, heard = count(sirens, start, end);
      bins.push({start, end, reports:start < eventsFrom ? null : count(events, start, end),
        sirens:!heard && (start < sirensFrom || end > sirensAt + 90) ? null : heard});
    }
    return {start:now - hours * HOUR, end:now, bins};
  }

  function areas({events, sirens, at, eventsFrom = 0, window = 2 * HOUR}) {
    const known = before(events, at), alerts = before(sirens, at);
    const seen = (rows, from, to) => from < eventsFrom ? null : count(rows, from, to);
    const list = AREAS.map(area => {
      const mine = known && known.filter(e => areaOf(e) === area.id);
      // Siren data covers Israel only, so other areas have no siren number at all.
      const sirenCount = area.id === 'israel' ? count(alerts, at - window, at) : undefined;
      return {area, recent:seen(mine, at - window, at), before:seen(mine, at - 2 * window, at - window),
        latest:mine ? mine.reduce((m, e) => Math.max(m, e.ts), 0) || null : null, sirens:sirenCount};
    }).sort((a, b) => (b.sirens || 0) * 1000 + (b.recent || 0) - ((a.sirens || 0) * 1000 + (a.recent || 0)) || (b.latest || 0) - (a.latest || 0));
    return {list, noPlace:known && known.filter(e => e.ts > at - window && !placeOf(e)).length};
  }
  return {AREAS, areaOf, placeOf, publisher, cleanText, stories, timeline, areas, before};
});
