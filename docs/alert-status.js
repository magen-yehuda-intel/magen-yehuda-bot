/* One plain-language alert summary from every source Magen can reach. Pure: shared by the page and Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MagenAlertStatus = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const FRESH = 600;    // a report this recent leads the screen
  const WINDOW = 1800;  // older reports are history, not status
  const OFFICIAL = 'Check official updates.';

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
   * history: [{ts, areas}] recorded sirens
   * An empty source or a stand-down never produces an all-clear.
   */
  function summarize({mirror = 'pending', live = [], official = 'pending', notices = [], history = [], region = null, now}) {
    const active = live.filter(r => r.kind === 'siren');
    if (active.length) {
      return {key: 'active', tone: 'danger', title: 'Sirens active now',
        detail: describe(uniqueAreas(active), region) || 'Open official updates for the areas.'};
    }
    const at = (kind) => notices.filter(n => n.kind === kind).map(n => ({at: n.published_at}));
    const siren = newest([...at('siren'), ...history.map(h => ({at: h.ts}))], now);
    const early = live.some(r => r.kind === 'early') ? {at: now, live: true} : newest(at('early'), now);
    const ended = newest(at('ended'), now);

    if (siren && now - siren.at <= FRESH) {
      const areas = describe(uniqueAreas(history.filter(h => h.ts <= now + 60 && now - h.ts <= FRESH)), region);
      const extra = early && early.at > siren.at ? 'A newer early warning is out.'
        : ended && ended.at > siren.at ? 'Stand-down for some areas only. Check yours.' : '';
      return {key: 'siren', tone: 'danger', title: `Sirens reported ${ago(now - siren.at)}`,
        detail: [areas, extra].filter(Boolean).join(' · ') || 'Open official updates for the areas.'};
    }
    if (early && now - early.at <= FRESH) {
      return {key: 'early', tone: 'warn', title: early.live ? 'Early warning now' : `Early warning ${ago(now - early.at)}`,
        detail: 'Sirens may follow. Check your area.'};
    }
    if (live.some(r => r.kind === 'notice')) {
      return {key: 'notice', tone: 'recent', title: 'Home Front Command notice', detail: 'Open official updates to read it.'};
    }
    const last = [siren, early].filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (last) {
      return {key: 'recent', tone: 'recent', title: `Last alert ${ago(now - last.at)}`, detail: `Not an all-clear. ${OFFICIAL}`};
    }
    if (mirror === 'down' && official === 'down') {
      return {key: 'down', tone: 'unknown', title: 'Alert sources unavailable', detail: 'Use Home Front Command directly.'};
    }
    if (mirror === 'down' || official === 'down') {
      return {key: 'partial', tone: 'unknown', title: 'Some alert sources are down', detail: `Magen may miss alerts. ${OFFICIAL}`};
    }
    if (mirror === 'pending' || official === 'pending') {
      return {key: 'pending', tone: 'unknown', title: 'Checking alerts…', detail: 'Connecting to the alert sources.'};
    }
    return {key: 'quiet', tone: 'quiet', title: 'No recent alerts seen here', detail: `Not an all-clear. ${OFFICIAL}`};
  }
  return {summarize, ago, areasText, uniqueAreas};
});
