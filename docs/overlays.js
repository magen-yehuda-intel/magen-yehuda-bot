/* The live layer over the map: headlines, quick overlay switches, and what is new.
   Alerts are not decided here. The status line and siren pins come from the alert sources. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const PREFS_KEY = 'magen.display', HEADLINES = 6, HEADLINE_MS = 7000, NEW_SECONDS = 900;
  const prefs = {timeline:true, headlines:true};
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    for (const key of Object.keys(prefs)) if (typeof saved?.[key] === 'boolean') prefs[key] = saved[key];
  } catch (_) {}

  // ── What the reader chose to see ──
  function setPref(name, on) {
    prefs[name] = on;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (_) {}
    apply();
  }
  function apply() {
    document.body.classList.toggle('no-timeline', !prefs.timeline);
    $('tl-show').hidden = prefs.timeline;
    // Without the timeline there is no way back to now, so hiding it always returns to now.
    if (!prefs.timeline && MagenView.at !== null) MagenWarRoom.goLive();
    readHeadlines(); sync(); map.invalidateSize();
  }

  // ── Headlines: one report at a time, newest first ──
  let stories = [], index = 0, shownKey = '', held = false;
  function readHeadlines() {
    const now = Date.now() / 1000;
    stories = prefs.headlines && MagenView.at === null ? MagenSituation.stories(feedEvents.filter(e => e.ts > now - 7200 && e.ts <= now + 1 &&
      (!MagenView.area || MagenSituation.areaOf(e) === MagenView.area))).slice(0, HEADLINES) : [];
    const kept = stories.findIndex(s => MagenNewsPins.storyKey(s.lead) === shownKey);
    index = Math.max(0, kept);
    paintHeadline();
  }
  function paintHeadline() {
    const box = $('headline'), story = stories[index];
    box.hidden = !story;
    if (!story) { shownKey = ''; box.replaceChildren(); return; }
    const e = story.lead, key = MagenNewsPins.storyKey(e), moved = key !== shownKey;
    shownKey = key;
    const item = make('span', moved ? 'headline-item moved' : 'headline-item'), meta = make('span', 'headline-meta');
    const place = make('b', '', MagenSituation.placeOf(e) || 'No clear place'), source = make('span', '', e.src || 'Unknown source');
    place.dir = source.dir = 'auto';
    meta.append(place, ' · ', source, ' · ', agoNode(e.ts));
    const text = make('span', 'headline-text', MagenSituation.cleanText(e.text).replace(/\s+/g, ' ')); text.dir = 'auto';
    item.append(meta, text);
    box.replaceChildren(item);
  }
  function openHeadline() {
    const e = stories[index]?.lead;
    if (!e) return;
    if (!MagenNewsPins.located(e)) return showPanel('feed');
    flyToEvent(e.lat, e.lon, e.text, e.src, e.loc, e);
    MagenNewsBubbles.open(MagenNewsPins.pinId(e));
  }
  setInterval(() => {
    if (held || document.hidden || !stories.length) return;
    index = (index + 1) % stories.length; paintHeadline();
  }, HEADLINE_MS);
  for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']]) {
    $('headline').addEventListener(on, () => { held = true; });
    $('headline').addEventListener(off, () => { held = false; });
  }
  $('headline').addEventListener('click', openHeadline);

  // ── Quick switches on the map itself ──
  const layer = name => ({on:() => activeState[name], flip:() => toggleLayer(name)});
  const extra = name => ({on:() => MagenGlobeExtras.on(name), flip:() => MagenGlobeExtras.toggle(name), only3D:true});
  const SWITCHES = [
    ['Reports', 'news', layer('osint')],
    ['Sirens', 'siren', layer('sirens')],
    ['Countries', 'areas', layer('borders')],
    ['Aircraft', 'plane', layer('aircraft')],
    ['Satellites', 'orbit', extra('satellites')],
    ['Wind', 'wind', extra('wind')],
    ['Clouds', 'cloud', extra('weather-satellite')],
    ['Military sites', 'base', extra('sites')],
    ['Earthquakes', 'quake', layer('seismic')],
    ['Headlines', 'ticker', {on:() => prefs.headlines, flip:() => setPref('headlines', !prefs.headlines)}],
    ['Timeline', 'clock', {on:() => prefs.timeline, flip:() => setPref('timeline', !prefs.timeline)}],
  ].map(([label, icon, control]) => {
    const button = make('button', 'overlay-switch'); button.type = 'button';
    button.append(iconNode(icon), make('span', '', label));
    button.addEventListener('click', () => { control.flip(); sync(); });
    return {button, control};
  });
  $('overlay-list').append(...SWITCHES.map(s => s.button));

  function sync() {
    const flat = $('globe3d').hidden;
    for (const {button, control} of SWITCHES) {
      button.hidden = !!control.only3D && flat;
      button.setAttribute('aria-pressed', String(!!control.on()));
    }
    document.querySelectorAll('[data-pref]').forEach(row => {
      const on = prefs[row.dataset.pref];
      row.classList.toggle('layer-off', !on); row.setAttribute('aria-checked', String(on));
    });
  }
  function openTray(open) {
    $('overlay-tray').hidden = !open; $('overlays-open').setAttribute('aria-expanded', String(open));
    if (open) sync();
  }
  $('overlays-open').addEventListener('click', () => openTray($('overlay-tray').hidden));
  document.addEventListener('pointerdown', e => { if (!$('overlay-tray').hidden && !e.target.closest('#overlay-tray, #overlays-open')) openTray(false); });
  // A tap on the 3D map stays inside its frame; the page only notices that it lost focus.
  window.addEventListener('blur', () => { if (document.activeElement === $('globe3d')) openTray(false); });
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || $('overlay-tray').hidden) return;
    e.stopImmediatePropagation(); openTray(false); $('overlays-open').focus({preventScroll:true});
  }, true);
  document.querySelectorAll('[data-pref]').forEach(row => row.addEventListener('click', () => setPref(row.dataset.pref, !prefs[row.dataset.pref])));
  $('tl-hide').addEventListener('click', () => { setPref('timeline', false); $('tl-show').focus({preventScroll:true}); });
  $('tl-show').addEventListener('click', () => { setPref('timeline', true); $('tl-play').focus({preventScroll:true}); });

  // ── What arrived since the last look ──
  const seen = new Set();
  let readFrom = null;
  function markNew() {
    if (readFrom === feedEvents) return;
    readFrom = feedEvents;
    const first = !seen.size, cutoff = Date.now() / 1000 - NEW_SECONDS, fresh = new Set();
    for (const e of feedEvents) {
      const key = MagenNewsPins.storyKey(e);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!first && e.ts > cutoff) fresh.add(key);
    }
    if (!fresh.size) return;
    document.querySelectorAll('.feed-item').forEach(row => { if (fresh.has(row.dataset.key)) row.classList.add('is-new'); });
    if (currentPanel() !== 'feed') replay(navButton('feed'), 'bump', 900);
  }
  function replay(node, name, ms) {
    node.classList.remove(name); void node.offsetWidth; node.classList.add(name);
    setTimeout(() => node.classList.remove(name), ms);
  }

  const feedBefore = renderFeed;
  window.renderFeed = () => { feedBefore(); markNew(); readHeadlines(); };
  const panelBefore = applyPanel;
  window.applyPanel = name => {
    const was = currentPanel();
    panelBefore(name); openTray(false);
    if (name && name !== was) replay($(PANELS[name]), 'entering', 900);
  };

  // The 3D map takes a few seconds; show that it is on its way instead of a black screen.
  const loading = setInterval(() => {
    if (!window._lastGlobeAck && !$('globe3d').hidden) return;
    clearInterval(loading); $('map-loading').hidden = true;
  }, 300);

  window.MagenOverlays = {prefs, setPref, sync};
  apply();
})();
