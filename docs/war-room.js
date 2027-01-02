/* War room: one chosen moment and one chosen area drive the map, Areas and News.
   The alert status card never follows them. It always describes now. */
(() => {
  'use strict';
  const M = MagenSituation, $ = id => document.getElementById(id);
  const STEP = 300, STEPS = 24 * 12, WINDOW = 2 * 3600, STORY_HOURS = 6, STORY_LIMIT = 60;
  const SVG = 'http://www.w3.org/2000/svg';
  let playTimer = null, renderTimer = null, goingBack = false, barsPainted = '', areasPainted = '', stripPainted = '';

  // null means "not known". An empty list means "asked recently, and there were none".
  const sirens = () => { const rows = readAlerts().history; return rows.length || sirenHistoryFresh() ? rows : null; };
  const reports = () => feedCountsFresh() ? feedEvents : null;
  const areaById = id => M.AREAS.find(a => a.id === id) || null;
  const clock = ts => newsShortTime.format(ts * 1000);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const lastRead = () => clock(alertFeed.historyAt / 1000);

  function bars(svg, line, at) {
    const top = Math.max(1, ...line.bins.map(b => b.reports || 0)), nodes = [];
    const rect = (x, y, w, h, cls) => { const r = document.createElementNS(SVG, 'rect'); r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', w); r.setAttribute('height', h); r.setAttribute('class', cls); nodes.push(r); };
    line.bins.forEach((b, i) => {
      const later = b.start >= at ? ' later' : '';
      if (b.reports === null) rect(i, 10, 1, 30, 'unknown');
      else if (b.reports) { const h = Math.max(2, Math.sqrt(b.reports / top) * 30); rect(i + 0.14, 40 - h, 0.72, h, 'bar' + later); }
      if (b.sirens === null) rect(i, 0, 1, 6, 'unknown');
      else if (b.sirens) rect(i + 0.08, 0, 0.84, 6, 'siren' + later);
    });
    svg.setAttribute('viewBox', `0 0 ${line.bins.length} 40`);
    svg.replaceChildren(...nodes);
  }
  function timelineOf(events, alerts) {
    return M.timeline({events, sirens:alerts, now:Date.now() / 1000, eventsFrom:feedFrom, sirensFrom:alertFeed.historyFrom, sirensAt:alertFeed.historyAt / 1000});
  }

  function drawTimeline() {
    const now = Date.now() / 1000, past = MagenView.at !== null, at = viewNow();
    // One step of slack: without it the far left would be "too old" again a moment after every redraw.
    if (past && now - at > (STEPS + 1) * STEP) return setTime(now - STEPS * STEP);
    const range = $('tl-range'), known = reports(), alerts = sirens();
    const value = past ? Math.max(0, Math.round(STEPS - (now - at) / STEP)) : STEPS;
    if (document.activeElement !== range || !past) range.value = String(value);
    range.setAttribute('aria-valuetext', past ? `${clock(at)}, ${formatAgo(now - at)}` : 'Live');
    document.body.classList.toggle('past', past);
    $('tl-when').textContent = past ? clock(at) : 'Live';
    const recent = known && known.filter(e => e.ts > at - WINDOW && e.ts <= at).length;
    const missing = [
      alerts === null ? (alertFeed.historyState === 'pending' ? 'loading sirens' : 'siren history unavailable') : !sirenHistoryFresh() && (alertFeed.historyAt ? `sirens not updated since ${lastRead()}` : 'siren history incomplete'),
      known === null && (feedMode === 'connecting' ? 'loading reports' : 'report counts unavailable')].filter(Boolean);
    $('tl-info').textContent = missing.length ? missing.join(', ') : past ? `${formatAgo(now - at)} · not current` : `${plural(recent, 'report', 'reports')} in 2 h`;
    $('tl-live').hidden = !past; $('tl-key').hidden = past || missing.length > 0;
    $('past-tag').hidden = !past;
    if (past) $('past-tag').textContent = `Map at ${clock(at)}, not live${['aircraft', 'ships', 'fires', 'seismic'].some(k => activeState[k]) ? '. Aircraft, ships, fires and quakes show now' : ''}`;
    const line = timelineOf(known, alerts);
    const signature = JSON.stringify([line.bins.map(b => [b.reports, b.sirens]), past ? value : null]);
    if (signature !== barsPainted) { barsPainted = signature; bars($('tl-bars'), line, past ? at : Infinity); }
  }

  function refresh() {
    clearTimeout(renderTimer); renderTimer = null;
    drawTimeline(); renderFeed(); updateSirenMarkers();
  }
  function setTime(at) {
    MagenView.at = at; drawTimeline();
    if (!renderTimer) renderTimer = setTimeout(refresh, 120);
  }
  function goLive() { stop(); MagenView.at = null; refresh(); }
  function stop() {
    clearInterval(playTimer); playTimer = null;
    $('tl-play').setAttribute('aria-label', 'Replay the last 24 hours'); $('tl-play').querySelector('use').setAttribute('href', '#i-play');
  }
  function play() {
    if (playTimer) return stop();
    const now = Date.now() / 1000;
    if (MagenView.at === null) setTime(now - STEPS * STEP);
    $('tl-play').setAttribute('aria-label', 'Pause the replay'); $('tl-play').querySelector('use').setAttribute('href', '#i-pause');
    playTimer = setInterval(() => {
      const next = MagenView.at + 1800;
      if (next >= Date.now() / 1000) goLive(); else setTime(next);
    }, 600);
  }

  // ── Areas ──
  function situation() { return M.areas({events:reports(), sirens:sirens(), at:viewNow(), eventsFrom:feedFrom}); }
  function lastSiren() { const rows = M.before(sirens(), viewNow()); return rows && rows.length ? Math.max(...rows.map(r => r.ts)) : rows && 0; }
  function spark(area) {
    const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('class', 'spark'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    const known = reports();
    bars(svg, timelineOf(known && known.filter(e => M.areaOf(e) === area.id), area.id === 'israel' ? sirens() : []), MagenView.at ?? Infinity);
    return svg;
  }
  // A past view says so in the sentence itself: newer sirens may exist.
  function sirenLine() {
    const last = lastSiren(), at = MagenView.at, old = !sirenHistoryFresh() && alertFeed.historyAt ? ` Not updated since ${lastRead()}.` : '';
    if (last === null) return make('span', 'area-siren unknown', alertFeed.historyState === 'pending' ? 'Loading siren history' : `Siren history unavailable.${old}`);
    const line = make('span', last ? 'area-siren' : 'area-siren none');
    if (last) line.append(at === null ? 'Last recorded siren ' : `Last siren before ${clock(at)}: `, clockNode(last), ' · ', agoNode(last), at === null ? '' : '. Not current.', old && ` ${old.trim()}`);
    else if (at !== null) line.append(`No sirens in the loaded history before ${clock(at)}. Not current.`, old);
    else line.append(alertFeed.historyFrom ? `No sirens recorded since ${clock(alertFeed.historyFrom)}.` : 'No sirens recorded in 24 h.', ' Not an all-clear.', old);
    return line;
  }
  function card({area, recent, before, latest}) {
    const button = make('button', 'area-card'); button.type = 'button'; button.dataset.area = area.id;
    const head = make('span', 'area-head'), name = make('span', 'area-name', area.name), figure = make('span', 'area-figure');
    if (area.note) name.append(make('small', '', area.note));
    figure.append(make('b', '', recent === null ? '–' : String(recent)), make('small', '', recent === null ? 'not available' : recent === 1 ? 'report in 2 h' : 'reports in 2 h'));
    head.append(name, figure);
    const foot = make('span', 'area-foot');
    if (latest) foot.append('Newest ', agoNode(latest), before === null ? '' : ` · ${before} in the 2 h before`);
    else foot.append(recent === null ? 'Report counts are unavailable right now.' : 'No reports seen.');
    button.append(head, spark(area));
    if (area.id === 'israel') button.append(sirenLine());
    button.append(foot);
    button.addEventListener('click', () => openArea(area.id));
    return button;
  }
  // Grouping is the heavy step, so it runs only when the reports, the area or the minute change.
  let keyedFeed = null, feedKey = '', storyKey = '', storyList = [];
  function stories(area) {
    if (keyedFeed !== feedEvents) { keyedFeed = feedEvents; feedKey = feedEvents.map(e => `${e.ts}${M.placeOf(e)}${(e.text || '').length}`).join('|'); }
    const at = viewNow(), key = `${area.id}|${Math.floor(at / 60)}|${feedKey}`;
    if (key !== storyKey) {
      storyKey = key;
      storyList = M.stories(feedEvents.filter(e => e.ts > at - STORY_HOURS * 3600 && e.ts <= at && M.areaOf(e) === area.id));
    }
    return storyList;
  }
  function newsButton(label) {
    const button = make('button', 'text-btn', label); button.type = 'button';
    button.addEventListener('click', () => showPanel('feed')); return button;
  }
  function detail(area, row) {
    const facts = make('div', 'area-facts');
    const fact = (value, label) => { const box = make('div'); box.append(make('b', '', value === null ? '–' : String(value)), make('small', '', label)); facts.append(box); };
    fact(row.recent, 'reports in the last 2 h'); fact(row.before, 'in the 2 h before');
    const nodes = [facts, spark(area)];
    if (area.id === 'israel') nodes.push(sirenLine());
    nodes.push(make('p', 'hint', 'These are public reports, not a measure of danger.'), make('h3', '', `Stories from the last ${STORY_HOURS} h`));
    const list = stories(area);
    if (reports() === null) nodes.push(make('p', 'empty', 'The full report list is unavailable right now, so some reports may be missing. Magen will retry.'));
    else if (!list.length) nodes.push(make('p', 'empty', 'No reports seen here in this period.'));
    nodes.push(...list.slice(0, STORY_LIMIT).map(storyRow));
    if (list.length > STORY_LIMIT) nodes.push(newsButton(`Showing the newest ${STORY_LIMIT} of ${list.length}. Open News for more`));
    return nodes;
  }
  function renderAreas() {
    const view = situation(), area = currentPanel() === 'areas' ? areaById(MagenView.area) : null, body = $('areas-body');
    renderStrip(view);
    $('areas-panel').classList.toggle('sheet', !!area);
    $('area-back').hidden = !area; $('areas-title').textContent = area ? area.name : 'Areas';
    $('areas-sub').textContent = MagenView.at === null ? '' : `Until ${clock(MagenView.at)}`;
    if (currentPanel() !== 'areas') return;
    const signature = JSON.stringify([area?.id, MagenView.at, selectedNewsZone, view.noPlace, lastSiren(), alertFeed.historyState, sirenHistoryFresh() || alertFeed.historyAt,
      view.list.map(r => [r.area.id, r.recent, r.before, r.latest]), area && stories(area).map(s => [MagenNewsPins.storyKey(s.lead), s.events.length])]);
    if (signature === areasPainted) return;
    const same = areasPainted && JSON.parse(areasPainted)[0] === area?.id, top = body.scrollTop, focused = body.contains(document.activeElement) ? document.activeElement.dataset.area : null;
    areasPainted = signature;
    if (area) body.replaceChildren(...detail(area, view.list.find(r => r.area.id === area.id)));
    else {
      body.replaceChildren(make('p', 'hint', 'Open an area to see its reports and move the map there. Charts cover the last 24 hours. Numbers count public reports, not danger.'),
        ...view.list.filter(r => r.area.id !== 'other' || r.latest).map(card),
        newsButton(view.noPlace ? `${plural(view.noPlace, 'report', 'reports')} in 2 h with no clear place. Open News` : 'Open all news'));
    }
    body.scrollTop = same ? top : 0;
    if (focused) body.querySelector(`[data-area="${focused}"]`)?.focus({preventScroll:true});
  }
  function renderStrip(view) {
    const last = lastSiren(), ringing = last && viewNow() - last <= 600;
    const signature = JSON.stringify([MagenView.area, ringing, view.list.map(r => [r.area.id, r.recent])]);
    if (signature === stripPainted) return;
    stripPainted = signature;
    const strip = $('area-strip'), left = strip.scrollLeft, focused = strip.contains(document.activeElement) ? document.activeElement.dataset.area : null;
    strip.replaceChildren(...view.list.filter(r => r.area.id !== 'other').map(r => {
      const chip = make('button', 'area-chip'); chip.type = 'button'; chip.dataset.area = r.area.id;
      const siren = r.area.id === 'israel' && ringing;
      chip.classList.toggle('siren', !!siren); chip.setAttribute('aria-pressed', String(MagenView.area === r.area.id));
      chip.setAttribute('aria-label', `${r.area.name}: ${r.recent === null ? 'report count unavailable' : plural(r.recent, 'report', 'reports') + ' in 2 hours'}${siren ? ', recent sirens' : ''}`);
      if (siren) chip.append(iconNode('warn'));
      chip.append(r.area.name, make('b', '', r.recent === null ? '–' : String(r.recent)));
      chip.addEventListener('click', () => openArea(r.area.id));
      return chip;
    }));
    strip.scrollLeft = left;
    if (focused) strip.querySelector(`[data-area="${focused}"]`)?.focus({preventScroll:true});
  }

  function selectArea(id) {
    const area = areaById(id), zone = $('event-zone-unlock');
    MagenView.area = area ? area.id : null;
    selectedEventZone = null; window.MagenNewsBubbles?.close();
    zone.hidden = !area; if (area) zone.textContent = `${area.name} · Show whole map`;
    $('feed-area').value = area ? area.id : '';
    const span = area ? area.altitude : 3800000;
    map.flyTo(area ? [area.lat, area.lon] : [28, 52], span < 500000 ? 8 : span < 1000000 ? 7 : span < 1600000 ? 6 : 5, {duration:0.8});
    renderFeed(); globe3dPush(true);
  }
  const address = tail => location.pathname + location.search + '#areas' + tail;
  function openArea(id) {
    if (currentPanel() === 'areas' && location.hash.startsWith('#areas/')) history.replaceState(history.state, '', address('/' + id));
    else {
      showPanel('areas');
      history.pushState({depth:(history.state?.depth || 0) + 1, area:true}, '', address('/' + id));
    }
    selectArea(id); map.invalidateSize();
    $('areas-panel').focus({preventScroll:true});
  }
  // A second press before the browser has moved must not go back twice and leave the site.
  function stepBack() {
    if (goingBack) return;
    goingBack = true; setTimeout(() => { goingBack = false; }, 600);
    history.back();
  }
  function backToAreas() {
    if (goingBack) return;
    if (history.state?.area) return stepBack();
    history.replaceState(history.state, '', address('')); fromAddress();
  }
  // Back from an area returns to the list; closing the panel keeps the map on the area.
  function fromAddress() {
    const [page, id] = location.hash.split('/');
    if (page !== '#areas') return renderAreas();
    if ((areaById(id)?.id || null) !== MagenView.area) selectArea(id); else renderAreas();
    map.invalidateSize();
  }

  const feedRender = renderFeed;
  window.renderFeed = () => { feedRender(); drawTimeline(); renderAreas(); };
  const sirenRender = renderSirenHistory;
  window.renderSirenHistory = () => { sirenRender(); drawTimeline(); renderAreas(); };
  const applyBefore = applyPanel;
  window.applyPanel = name => { applyBefore(name); renderAreas(); };
  const unlockBefore = unlockEventZone;
  window.unlockEventZone = () => {
    MagenView.area = null; $('feed-area').value = '';
    if (location.hash.startsWith('#areas/')) {
      // Leave the area's own history step, so the next Back press always does something.
      if (history.state?.area) stepBack(); else history.replaceState(history.state, '', address(''));
    }
    unlockBefore(); renderFeed();
  };

  $('tl-range').addEventListener('input', e => {
    stop(); const value = Number(e.target.value);
    if (value >= STEPS) goLive(); else setTime(Date.now() / 1000 - (STEPS - value) * STEP);
  });
  $('tl-play').addEventListener('click', play);
  $('tl-live').addEventListener('click', () => { goLive(); $('tl-play').focus({preventScroll:true}); });
  $('area-back').addEventListener('click', backToAreas);
  document.querySelector('#app-nav [data-panel="areas"]').addEventListener('click', () => { if (MagenView.area && $('areas-panel').classList.contains('sheet')) backToAreas(); }, true);
  $('feed-area').append(...M.AREAS.map(a => { const o = make('option', '', a.name); o.value = a.id; return o; }));
  $('feed-area').addEventListener('change', e => selectArea(e.target.value));
  window.addEventListener('popstate', () => { goingBack = false; fromAddress(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  setInterval(() => { drawTimeline(); renderAreas(); }, 15000);

  window.MagenWarRoom = {setTime, goLive, openArea, selectArea, situation, get playing() { return !!playTimer; }};
  // A desktop has room for the list beside the map, so it starts there.
  if (innerWidth >= 1025 && !location.hash) { history.replaceState(null, '', address('')); applyPanel('areas'); }
  refresh(); fromAddress();
})();
