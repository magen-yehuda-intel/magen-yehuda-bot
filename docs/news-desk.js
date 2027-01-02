/* Read-side policy for source-dated news. Uses the same code in Node tests and the dashboard. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MagenNewsDesk = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const HOUR = 3600000;
  const sections = {
    civil: {
      en: ['Civilian guidance', 'An official advisory shows what an authority is recommending or doing. A local or diplomatic precaution does not establish that an attack was ordered.'],
      he: ['הנחיות לציבור', 'הודעה רשמית מלמדת מה הרשות עשתה או ממליצה לעשות. צעד זהירות מקומי או דיפלומטי אינו אישור שניתנה הוראה לתקוף.'],
    },
    policy: {
      en: ['Decisions and public statements', 'Discussions, warnings and unnamed-source reports do not establish that a decision was made or carried out. Look for on-the-record confirmation.'],
      he: ['החלטות והצהרות', 'דיונים, אזהרות ודיווחים ממקורות ללא שם אינם מוכיחים שהתקבלה החלטה או שהיא בוצעה. חפשו אישור רשמי.'],
    },
    diplomacy: {
      en: ['Diplomacy', 'A call or a planned meeting shows a channel is open. It does not show that the parties reached an agreement.'],
      he: ['דיפלומטיה', 'שיחה או פגישה מתוכננת מעידות על ערוץ פתוח. הן אינן אומרות שהצדדים הגיעו להסכמה.'],
    },
    shipping: {
      en: ['Shipping and energy', 'Reports on shipping or prices indicate economic exposure. They do not, on their own, confirm who caused an incident or what happens next.'],
      he: ['ספנות ואנרגיה', 'דיווחים על ספנות או מחירים מעידים על השפעה כלכלית. הם לבדם לא מאשרים מי גרם לתקרית או מה יקרה בהמשך.'],
    },
  };
  function sourceLink(raw) {
    if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw) || /[\x00-\x20\\]/.test(raw)) return '';
    try {const url = new URL(raw); return url.hostname && !url.username && !url.password ? url.href : '';}
    catch (_) {return '';}
  }
  function eventSeconds(event) {
    const v = event.ts ?? event.timestamp;
    if (v == null || typeof v === 'boolean' || v === '') return 0;
    const value = Number(v);
    if (Number.isFinite(value)) return value > 1e12 ? value / 1000 : value;
    if (typeof v === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(v)) return Date.parse(v)/1000;
    return 0;
  }
  const norm = str => String(str || '').normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  function events(rows, hours, now) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(e => e && typeof e.text === 'string' && e.text.trim().length > 5 &&
      !/^(?:fire|seismic|earthquake|thermal anomaly)$/i.test(e.type || '') &&
      !/^(?:nasa[ -]firms|firms|usgs)$/i.test(e.src || e.source || '') &&
      !/(?:fire|seismic|thermal anomaly)/i.test(e.sub_event_type || ''))
      .map(e => ({...e, ts:eventSeconds(e), src:String(e.src || e.source || ''), loc:String(e.loc || e.location || '').trim(), link:sourceLink(e.link || e.url)}))
      .filter(e => e.ts > 0 && now - e.ts * 1000 >= 0 && now - e.ts * 1000 <= hours * HOUR)
      .sort((a,b) => b.ts-a.ts);
  }
  function snapshotCurrent(snapshot, now) {
    const stamp=Date.parse(snapshot?.generated_at);
    return !!(Array.isArray(snapshot?.articles) && Number.isFinite(stamp) && now >= stamp && now - stamp <= 2 * HOUR);
  }
  function selectFeed(api, snapshot, now=Date.now()) {
    const preferred=events(api?.events,48,now).map(e=>({...e,feedOrigin:'api'}));
    const backup=snapshotCurrent(snapshot,now) ? events(snapshot.articles,48,now).map(e=>({...e,feedOrigin:'snapshot'})) : [];
    const merged = new Map();
    for (const event of [...preferred, ...backup]) {
      const key=[norm(event.src),Math.floor(event.ts),norm(event.text).slice(0,100)].join('|');
      const prev=merged.get(key);
      if (!prev) merged.set(key,event);
      else if (!prev.link && event.link) merged.set(key,{...prev,link:event.link});
    }
    const output=[...merged.values()].sort((a,b) => b.ts-a.ts);
    return {events:output, mode:preferred.length ? 'live' : backup.length ? 'snapshot' :
      Array.isArray(api?.events) && api.events.length === 0 ? 'empty' : 'unavailable'};
  }
  function feedModeForView(shown, overallMode) {
    if (!shown.length) return overallMode === 'live' || overallMode === 'snapshot' ? 'filtered-empty' : overallMode;
    return shown.some(e=>e.feedOrigin==='api') ? 'live' : 'snapshot';
  }
  function viewAnalysis(snapshot, hours, now=Date.now(), lang='en') {
    if (!snapshotCurrent(snapshot,now)) return [];
    const picked = events(snapshot.articles,hours,now).filter(e => sections[e.topic] && e.link);
    return Object.keys(sections).flatMap(topic => {
      const items=picked.filter(item => item.topic===topic);
      const [label, context]=sections[topic][lang] || sections[topic].en;
      return items.length ? [{topic,label,context,items:items.slice(0,4),total:items.length}] : [];
    });
  }
  function viewBrief(snapshot, hours, now=Date.now()) {
    if (!snapshotCurrent(snapshot,now)) return null;
    const section=snapshot.briefs?.[String(hours)];
    if (!section || !['generated','source_recap'].includes(section.mode) || !Array.isArray(section.notes)) return null;
    const key=r=>JSON.stringify([sourceLink(r?.link),r?.src,Number(r?.ts)]);
    const eligible=new Set(events(snapshot.articles,hours,now).filter(a=>a.link).map(key));
    const notes=section.notes.filter(n=>typeof n?.en==='string' && typeof n?.he==='string' &&
      n.en.trim() && n.he.trim() && Array.isArray(n.refs) && n.refs.length>0 && n.refs.every(r=>eligible.has(key(r))));
    if (!notes.length) return null;
    const takeaway=notes.length===section.notes.length ? section.takeaway : null;
    return {mode:section.mode,notes:notes.slice(0,3),takeaway};
  }
  function viewChanges(snapshot, now=Date.now()) {
    if (!snapshotCurrent(snapshot,now)) return null;
    const unavailable={status:'unavailable',since:null,items:[]};
    const delta=snapshot.changes;
    const since=Date.parse(delta?.since), stamp=Date.parse(snapshot.generated_at);
    if (!['changed','unchanged','partial'].includes(delta?.status) || !Number.isFinite(since) ||
        !(stamp>since && stamp-since<=2*HOUR) || !Array.isArray(delta.items) || delta.items.length>3) return unavailable;
    const key=r=>JSON.stringify([sourceLink(r?.link),r?.src,Number(r?.ts)]);
    const rows=events(snapshot.articles,48,now).filter(a=>a.link && a.ts*1000>since && a.ts*1000<=stamp &&
      ['official','reported'].includes(a.kind));
    const index=new Map(rows.map(row=>[key(row),row]));
    const items=delta.items.map(r=>index.get(key(r)));
    if (items.some(row=>!row) || new Set(items).size!==items.length ||
        (delta.status==='changed' && !items.length) || (delta.status==='unchanged' && items.length)) return unavailable;
    return {status:delta.status,since:delta.since,items};
  }
  return {selectFeed, feedModeForView, viewAnalysis, viewBrief, viewChanges, snapshotCurrent, sourceLink};
});
