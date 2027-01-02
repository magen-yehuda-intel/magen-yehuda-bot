/* One plain-language alert summary from every source Magen can reach. Pure: shared by the page and Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MagenAlertStatus = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const FRESH = 600;    // a report this recent leads the screen
  const WINDOW = 1800;  // older reports are history, not status
  const OFFICIAL = 'Follow official instructions.';
  const UNLISTED = `Areas are not listed yet. ${OFFICIAL}`;

  // Each needs different action (an earthquake means going outside), so neither is ever called a siren.
  const OTHER = {infiltration:'Infiltration alert', quake:'Earthquake alert'};

  function ago(seconds) {
    const s = Math.max(0, seconds);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
  }
  function uniqueAreas(rows) {
    return [...new Set(rows.flatMap(r => Array.isArray(r.areas) ? r.areas : [])
      .filter(a => typeof a === 'string' && a.trim()))];
  }
  // Hebrew place names sit inside an English sentence, so isolate each one.
  function areasText(list, shown = 2) {
    if (!list.length) return '';
    const names = list.slice(0, shown).map(a => `\u2068${a}\u2069`).join(', ');
    return list.length > shown ? `${names} +${list.length - shown} areas` : names;
  }
  // Two names out of hundreds mislead, so a wide attack is described by count and region.
  function describe(list, region) {
    const where = list.length > 2 && region ? region(list) : '';
    return where ? `${list.length} areas, including ${where}` : areasText(list);
  }
  function newest(rows, now) {
    return rows.filter(r => Number.isFinite(r.at) && r.at <= now + 60 && now - r.at <= WINDOW)
      .sort((a, b) => b.at - a.at)[0] || null;
  }

  /**
   * mirror: 'pending' | 'ok' | 'down'      live: [{kind, areas}] from the siren mirror
   * official: 'pending' | 'ok' | 'down'    notices: [{kind, published_at}] from Home Front Command's channel
   * history: [{ts, areas}] recorded sirens; other: [{ts, areas, kind}] recorded infiltrations and earthquakes
   * An empty source or a stand-down never produces an all-clear.
   */
  function summarize({mirror = 'pending', live = [], official = 'pending', notices = [], history = [], other = [], region = null, now}) {
    const at = (kind) => notices.filter(n => n.kind === kind).map(n => ({at: n.published_at}));
    const siren = newest([...at('siren'), ...history.map(h => ({at: h.ts}))], now);
    const early = live.some(r => r.kind === 'early') ? {at: now, live: true} : newest(at('early'), now);
    const ended = newest(at('ended'), now);
    const others = Object.keys(OTHER).map(kind => {
      const rows = live.filter(r => r.kind === kind);
      const last = rows.length ? {at: now} : newest([...at(kind), ...other.filter(h => h.kind === kind).map(h => ({at: h.ts}))], now);
      return last && {...last, kind, live: rows.length > 0,
        areas: uniqueAreas(rows.length ? rows : other.filter(h => h.kind === kind && h.ts <= now + 60 && now - h.ts <= FRESH))};
    }).filter(Boolean).sort((a, b) => b.live - a.live || b.at - a.at);
    const freshOthers = others.filter(o => now - o.at <= FRESH);
    const named = o => `${OTHER[o.kind]} ${o.live ? 'now' : ago(now - o.at)}`;
    const alsoOther = freshOthers.map(o => `${named(o)}.`).join(' ');
    const active = live.filter(r => r.kind === 'siren');
    if (active.length) {
      return {key: 'active', tone: 'danger', note: alsoOther, title: 'Sirens active now',
        detail: [describe(uniqueAreas(active), region), alsoOther].filter(Boolean).join(' · ') || UNLISTED};
    }
    const freshSiren = siren && now - siren.at <= FRESH;
    const lead = freshOthers[0];
    if (lead && (lead.live || !freshSiren || lead.at > siren.at)) {
      const note = [freshSiren && `Sirens reported ${ago(now - siren.at)}.`, ...freshOthers.slice(1).map(o => `${named(o)}.`),
        early && early.at > lead.at && 'A newer early warning is out.',
        ended && ended.at > lead.at && 'Stand-down for some areas only. Check yours.'].filter(Boolean).join(' ');
      return {key: lead.kind, tone: 'danger', live: lead.live, areas: lead.areas, note, title: named(lead),
        detail: [describe(lead.areas, region), note].filter(Boolean).join(' · ') || UNLISTED};
    }
    if (freshSiren) {
      const areas = describe(uniqueAreas(history.filter(h => h.ts <= now + 60 && now - h.ts <= FRESH)), region);
      const extra = [alsoOther, early && early.at > siren.at ? 'A newer early warning is out.'
        : ended && ended.at > siren.at ? 'Stand-down for some areas only. Check yours.' : ''].filter(Boolean).join(' ');
      return {key: 'siren', tone: 'danger', note: extra, title: `Sirens reported ${ago(now - siren.at)}`,
        detail: [areas, extra].filter(Boolean).join(' · ') || UNLISTED};
    }
    if (early && now - early.at <= FRESH) {
      return {key: 'early', tone: 'warn', title: early.live ? 'Early warning now' : `Early warning ${ago(now - early.at)}`,
        detail: 'Sirens may follow. Check your area.'};
    }
    if (live.some(r => r.kind === 'notice')) {
      return {key: 'notice', tone: 'recent', title: 'Home Front Command notice', detail: OFFICIAL};
    }
    const last = [siren, early, ...others].filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (last) {
      return {key: 'recent', tone: 'recent', title: `Last alert ${ago(now - last.at)}`, detail: 'Not an all-clear.'};
    }
    if (mirror === 'down' && official === 'down') {
      return {key: 'down', tone: 'unknown', title: 'Alert sources unavailable', detail: OFFICIAL};
    }
    if (mirror === 'down' || official === 'down') {
      return {key: 'partial', tone: 'unknown', title: 'Some alert sources are down', detail: 'Magen may miss alerts.'};
    }
    if (mirror === 'pending' || official === 'pending') {
      return {key: 'pending', tone: 'unknown', title: 'Checking alerts…', detail: 'Connecting to the alert sources.'};
    }
    return {key: 'quiet', tone: 'quiet', title: 'No recent Israel alerts', detail: 'Not an all-clear.'};
  }
  return {summarize, ago, areasText, uniqueAreas};
});
