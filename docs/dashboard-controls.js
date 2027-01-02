/* Map settings shared by the 3D and 2D maps. A control never silently changes a hidden map. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const each = (selector, fn) => document.querySelectorAll(selector).forEach(fn);
  const legacyOnly = new Set(['military','labels','infra','nuclear','missiles','naval','ad','airbases','irgc','energy','sam','waterways','patrol','gpsjam','gulfenergy','strikes','correlations']);
  const countryNames = ['Iran','Israel','Lebanon','Syria','Iraq','Jordan','Saudi Arabia','United Arab Emirates','Yemen','Oman','Kuwait','Qatar'];
  const defaults = Object.fromEntries(Object.keys(activeState).map(k => [k, ['borders','osint','sirens'].includes(k)]));
  const MAX_MARKS = 24, MAX_SIREN_PINS = 4;  // the globe draws at most 24 marks
  const extras = {satellites:false, wind:false, 'weather-satellite':false};  // extra layers only the 3D map has
  let density = 'sparse', globeSites = false, batch = false, lastAck = null, readyTimer, noticeTimer;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('centcom-config') || 'null'); } catch (_) {}
  const originals = {toggleLayer, setAircraftMode, setFireMode, renderFeed, renderOSINTMarkers, toggleGlobe3d, setBasemap};

  function notice(text) {
    const el = $('map-setting-status');
    el.hidden = false; el.textContent = text;
    clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { el.hidden = true; }, 5000);
  }
  function is3D() { return !$('globe3d').hidden; }
  function need2D(what) {
    if (!is3D()) return;
    toggleGlobe3d();
    notice(`${what} only on the 2D map, so Magen switched to it.`);
  }
  function setSwitch(el, on) { el.classList.toggle('layer-off', !on); el.setAttribute('aria-checked', String(!!on)); }
  function sync() {
    const mode = is3D() ? '3d' : '2d';
    each('.sb-row[data-layer]', row => setSwitch(row, activeState[row.dataset.layer]));
    each('[data-only]', el => { el.hidden = el.dataset.only !== mode; });
    each('[data-renderer]', el => { el.classList.toggle('active', el.dataset.renderer === mode); el.setAttribute('aria-pressed', String(el.dataset.renderer === mode)); });
    setSwitch($('basemap-row'), currentBasemap === 'viirs');
    setSwitch($('globe-sites'), globeSites);
    $('aircraft-mode').value = String(aircraftMode);
    $('fire-mode').value = String(fireMode);
    $('globe-density').value = density;
    $('strike-window').value = String(window._strikeWindowHours || 48);
    each('#feed-time-bar .feed-time-chip', el => { const on = Number(el.dataset.hours) === feedTimeHours; el.classList.toggle('active', on); el.setAttribute('aria-pressed', String(on)); });
    const shown = Object.values(activeState).filter(Boolean).length;
    $('layer-status').textContent = `${shown} map ${shown === 1 ? 'layer' : 'layers'} on`;
    window.MagenOverlays?.sync();
    if (!batch && globe3dReady) globe3dPush();
  }

  window.toggleLayer = name => {
    if (name === 'aircraft') return setAircraftMode(activeState.aircraft ? 0 : 1);
    if (name === 'fires') return setFireMode(activeState.fires ? 0 : 4);
    if (legacyOnly.has(name) && is3D()) { need2D('This layer shows'); if (activeState[name]) { sync(); return; } }
    originals.toggleLayer(name); sync();
  };
  window.setAircraftMode = mode => { originals.setAircraftMode(mode); if (mode === 3) need2D('Civilian-only aircraft show'); sync(); };
  window.setFireMode = mode => { originals.setFireMode(mode); if (mode) need2D('Fires show'); sync(); };
  window.setStrikeWindow = value => {
    need2D('Strikes show');
    const n = Number(value); window._strikeWindowHours = [24,48,168].includes(n) ? n : 48;
    localStorage.setItem('strikeWindow', window._strikeWindowHours);
    sync(); renderStrikeEvents();
  };
  window.setBasemap = name => { need2D('Night lights show'); originals.setBasemap(name); sync(); };

  function newsMatches(e, ignoreCategories = false) {
    const now = viewNow(), ts = e.ts || e.timestamp || 0;
    const src = String(e.src || e.source || '').toLowerCase(), type = String(e.type || e.sub_event_type || '').toLowerCase();
    return (!feedTimeHours || ts >= now - feedTimeHours*3600) && ts <= now + (MagenView.at === null ? 600 : 0) &&
      (!MagenView.area || MagenSituation.areaOf(e) === MagenView.area) &&
      !/nasa|firms/.test(src) && !type.includes('fire') &&
      (ignoreCategories || !feedActiveCats.size || feedActiveCats.has(e.side || 'unknown')) &&
      (!feedQuery || feedSearchText(e).includes(feedQuery));
  }
  function buildCatChips() {
    const data = feedEvents.filter(e => newsMatches(e, true));
    const focused = $('feed-cat-bar').contains(document.activeElement) ? document.activeElement.dataset.cat : null;
    $('feed-cat-bar').replaceChildren(...[['','All'], ...Object.entries(SIDE_LABELS)].map(([key,label]) => {
      const on = key ? feedActiveCats.has(key) : !feedActiveCats.size;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'feed-cat-chip'; b.dataset.cat = key || 'all';
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
      b.textContent = `${label} ${data.filter(e => !key || (e.side || 'unknown') === key).length}`;
      b.addEventListener('click', () => {
        if (!key) feedActiveCats.clear(); else if (!feedActiveCats.delete(key)) feedActiveCats.add(key);
        $('feed-list').scrollTop = 0; renderFeed();
      });
      return b;
    }));
    if (focused) document.querySelector(`#feed-cat-bar [data-cat="${focused}"]`)?.focus({preventScroll:true});
    const used = feedActiveCats.size + (MagenView.area ? 1 : 0);
    $('feed-filter-toggle').classList.toggle('filtered', used > 0);
    $('feed-filter-toggle').lastChild.textContent = used ? `Filter (${used})` : 'Filter';
  }
  window.renderOSINTMarkers = events => originals.renderOSINTMarkers((events || []).filter(e => newsMatches(e)));
  window.syncMapToFeed = () => { if (window._osintEvents) renderOSINTMarkers(window._osintEvents); if (globe3dReady) globe3dPush(); };
  window.renderFeed = () => { originals.renderFeed(); buildCatChips(); syncMapToFeed(); };

  function applyLayers(state, exact2D = false) {
    batch = true;
    Object.keys(activeState).forEach(k => {
      activeState[k] = !!state[k];
      if (activeState[k]) layers[k].addTo(map); else map.removeLayer(layers[k]);
    });
    aircraftMode = activeState.aircraft ? Math.max(1,aircraftMode) : 0;
    fireMode = activeState.fires ? (fireMode || 4) : 0;
    if (activeState.aircraft) loadAircraft(); if (activeState.fires) loadFIRMS();
    if (activeState.seismic) loadSeismic(); if (activeState.osint) loadOSINT();
    if (activeState.ships && !is3D()) loadShips(); if (activeState.gpsjam) loadGPSJam();
    if (exact2D) need2D('These layers show');
    batch = false; sync();
  }
  window.MagenGlobeExtras = {
    on:name => name === 'sites' ? globeSites : extras[name],
    toggle(name) { if (name === 'sites') globeSites = !globeSites; else extras[name] = !extras[name]; if (!is3D()) toggleGlobe3d(); sync(); },
  };
  function clearFeedHighlight() {
    if (window._feedHighlight) { map.removeLayer(window._feedHighlight); window._feedHighlight = null; }
  }
  function clearZone() { selectedEventZone = null; MagenView.area = null; $('feed-area').value = ''; $('event-zone-unlock').hidden = true; clearFeedHighlight(); }
  const noExtras = () => { for (const name of Object.keys(extras)) extras[name] = false; };
  window.clearAllLayers = () => { globeSites = false; noExtras(); clearZone(); applyLayers({}); notice('Everything is hidden from the map.'); };
  window.showAllLayers = () => applyLayers(Object.fromEntries(Object.keys(activeState).map(k => [k,true])), true);
  window.showUSOnly = () => applyLayers({borders:true,military:true,patrol:true}, true);
  window.showIranOnly = () => applyLayers({borders:true,nuclear:true,missiles:true,naval:true,ad:true,airbases:true,irgc:true,energy:true,sam:true}, true);
  window.saveConfig = () => {
    const cfg = {version:2, activeState:{...activeState}, aircraftMode, fireMode, feedTimeHours, feedCats:[...feedActiveCats], feedSearch:$('feed-search').value,
      currentBasemap, density, globeSites, extras:{...extras}, globeMap:$('globe3d-map').value, globeStyle:$('globe3d-style').value, selectedEventZone,
      renderer:is3D() ? '3d' : '2d', strikeWindow:window._strikeWindowHours, briefFontPct};
    localStorage.setItem('centcom-config', JSON.stringify(cfg)); notice('Saved. Magen will open with this view.');
  };
  window.resetConfig = () => {
    localStorage.removeItem('centcom-config'); localStorage.removeItem('strikeWindow');
    density = 'sparse'; globeSites = false; noExtras(); clearZone(); window.MagenWarRoom?.goLive(); MagenView.at = null;
    feedTimeHours = 2; feedActiveCats.clear(); feedQuery = ''; $('feed-search').value = '';
    aircraftMode = 0; fireMode = 0; window._strikeWindowHours = 48; map.stop(); map.setView([28,52],5);
    $('globe3d-map').value = 'esri-imagery'; $('globe3d-style').value = 'normal'; originals.setBasemap('carto');
    briefFontPct = 100; applyBriefFont();
    applyLayers(defaults); if (!is3D()) toggleGlobe3d(); renderFeed(); globe3dPush(true); notice('The map is back to its starting view.');
  };

  // At country scale the tags would pile up, so one pin stands for the country. The 2D map and Alerts list every place.
  function sirenPins() {
    const places = sirenPlaces().sort((a, b) => b.areas.length - a.areas.length);
    return places.slice(0, selectedEventZone || MagenView.area ? MAX_SIREN_PINS : 1).map(p => ({type:'pin', latitude:p.lat, longitude:p.lon, color:'red', effect:'siren',
      label:selectedEventZone || MagenView.area ? 'Siren reported' : 'Sirens in Israel'}));
  }
  // Every name tag covers part of a small map. Phones name only Israel, Iran and countries with reports.
  function countryAreas() {
    // A country's own pin carries its name beside the dot. A second name under the dot would be covered by its pulse.
    const pinned = new Set(activeState.osint && !selectedEventZone ? globe3dPins(feedEvents, Date.now() / 1000).map(p => p.label.split(' · ')[0]) : []);
    const ringing = activeState.sirens && sirenPlaces().length > 0;
    const inArea = name => !MagenView.area || MagenSituation.areaOf({loc:name}) === MagenView.area;
    return countryNames.filter(name => inArea(name) && (innerWidth > 1024 || pinned.has(name) || name === 'Israel' || name === 'Iran'))
      .map(name => ({type:'area', target:name, color:ringing && name === 'Israel' ? 'red' : 'cyan', label:density === 'off' || pinned.has(name) || (ringing && name === 'Israel' && !MagenView.area && !selectedEventZone) ? '' : name}));
  }
  window.globe3dPins = (events, nowS) => MagenNewsPins.createPins((events || []).filter(e => newsMatches(e)), {
    labels:density !== 'off', maxPins:innerWidth <= 1024 ? 8 : 12, freshAfter:MagenView.at === null ? nowS - 900 : Infinity});
  window.globe3dView = (includeCamera = true) => {
    const enabled = [];
    if (activeState.aircraft && aircraftMode !== 3) enabled.push(...(aircraftMode === 2 ? ['military'] : ['military','flights']));
    if (activeState.ships) enabled.push('ais-live-vessels');
    if (activeState.seismic) enabled.push('earthquakes');
    if (globeSites) enabled.push('military-installations');
    for (const name of Object.keys(extras)) if (extras[name]) enabled.push(name);
    const annotations = activeState.borders ? countryAreas() : [];
    if (activeState.sirens) annotations.push(...sirenPins());
    if (selectedEventZone) annotations.push({type:'pin',latitude:selectedEventZone.lat,longitude:selectedEventZone.lon,color:'amber',label:selectedEventZone.label,...(selectedEventZone.newsEvent ? {clientId:MagenNewsPins.pinId(selectedEventZone.newsEvent)} : {})});
    else if (activeState.osint) annotations.push(...globe3dPins(feedEvents, Date.now()/1000));
    const view = {layers:enabled, map:$('globe3d-map').value, style:$('globe3d-style').value, annotations:annotations.slice(0, MAX_MARKS),
      detection:{enabled:density !== 'off', densityPct:density === 'balanced' ? 50 : 25, allocationStrategy:'elastic'}};
    // The globe's default cloud images cover North America only, and its default filter hides most cloud here.
    if (extras['weather-satellite']) view.layerOptions = {'weather-satellite':{product:'clouds', infrared:'soft'}};
    const area = MagenSituation.AREAS.find(a => a.id === MagenView.area);
    if (includeCamera) view.camera = !selectedEventZone && area ? {lat:area.lat,lon:area.lon,altitude_m:area.altitude,heading_deg:0,pitch_deg:-90} : selectedEventZone ? {lat:selectedEventZone.lat,lon:selectedEventZone.lon,altitude_m:selectedEventZone.altitude,heading_deg:0,pitch_deg:-90} : {lat:30.5,lon:47,altitude_m:3800000,heading_deg:0,pitch_deg:-90};
    return view;
  };
  let dispatchTimer = null, pendingCamera = false, lastSent = '';
  window.globe3dPush = (includeCamera = false) => {
    const f = $('globe3d'); if (!globe3dReady || f.hidden) return;
    pendingCamera = pendingCamera || includeCamera;
    clearTimeout(dispatchTimer);
    dispatchTimer = setTimeout(() => {
      if (!globe3dReady || f.hidden) { pendingCamera = false; return; }
      const view = globe3dView(pendingCamera), body = JSON.stringify(view);
      // Sending the same marks again would redraw them and restart every wave.
      if (!pendingCamera && body === lastSent && window._lastGlobeAck?.ok) return;
      lastSent = pendingCamera ? '' : body; pendingCamera = false;
      const id = 'magen-' + (++globe3dSeq); window._lastGlobeCommand = {id, view};
      f.contentWindow.postMessage({type:'gev:view', ...window._lastGlobeCommand}, GLOBE3D_ORIGIN);
    }, 40);
  };
  window.lockEventZone = (lat, lon, label) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    const regional = countryNames.concat('United States','Persian Gulf','Middle East').some(n => n.toLowerCase() === String(label).trim().toLowerCase());
    selectedEventZone = {lat, lon, label:String(label).slice(0,60), altitude:regional ? 1200000 : 180000};
    map.flyTo([lat,lon], regional ? 5 : 8, {duration:0.8});
    $('event-zone-unlock').hidden = false; $('event-zone-unlock').textContent = selectedEventZone.label + ' · Show whole map';
    if (innerWidth <= 1024) closeMobilePanels();
    globe3dPush(true);
  };
  window.unlockEventZone = () => { clearZone(); map.flyTo([28,52],5,{duration:0.8}); globe3dPush(true); };

  const LEGEND = {
    '3d': [['#ffb84d','News report. Tap the pin to read it'],['#ef4444','Sirens in the last 10 minutes. Exact places are on the 2D map'],['#22d3ee','Country borders']],
    '2d': [['#ef4444','Sirens in the last 10 minutes'],['#3b82f6','US air base'],['#06b6d4','US naval base'],['#fbbf24','Iran nuclear site'],['#fb923c','Iran missile, oil or gas site'],['#f9a8d4','Iran naval base'],['#facc15','Iran air defense or power plant'],['#c084fc','Iran air base'],['#f87171','IRGC facility'],['#ff8800','Fire seen by satellite'],['#a855f7','Earthquake']],
  };
  function refreshLegend() {
    $('legend').replaceChildren(...LEGEND[is3D() ? '3d' : '2d'].map(([color,text]) => {
      const row = document.createElement('div'); row.className = 'legend-item';
      const dot = document.createElement('span'); dot.className = 'legend-dot'; dot.style.background = color;
      row.append(dot, text); return row;
    }));
  }
  window.toggleGlobe3d = () => {
    originals.toggleGlobe3d(); map.invalidateSize(); refreshLegend();
    const previousBatch = batch; batch = true; sync(); batch = previousBatch;
    if (!is3D() && activeState.ships) loadShips();
    if (is3D()) { if (!batch) globe3dPush(!!(selectedEventZone || MagenView.area)); startReadyTimer(); }
  };
  function startReadyTimer() {
    clearTimeout(readyTimer);
    if (!globe3dReady) readyTimer = setTimeout(() => { if (is3D() && !globe3dReady) { toggleGlobe3d(); notice('The 3D map did not load. Showing the 2D map.'); } }, 30000);
  }
  map.on('locationfound', e => lockEventZone(e.latlng.lat, e.latlng.lng, 'Your location'));
  map.on('locationerror', () => notice('Your location is not available. Check the browser permission.'));
  window.addEventListener('message', ev => {
    const f = $('globe3d'); if (ev.origin !== GLOBE3D_ORIGIN || ev.source !== f.contentWindow || !ev.data) return;
    if (ev.data.type === 'gev:ready') { globe3dReady = true; lastSent = ''; clearTimeout(readyTimer); globe3dPush(!!(selectedEventZone || MagenView.area)); }
    if (ev.data.type === 'gev:view-applied') {
      lastAck = ev.data; window._lastGlobeAck = lastAck;
      if (!lastAck.ok) { console.warn('3D setting failed', lastAck); notice('The 3D map could not apply that setting.'); }
    }
  });

  each('.sb-row[data-layer]', row => row.addEventListener('click', () => toggleLayer(row.dataset.layer)));
  each('[data-renderer]', el => el.addEventListener('click', () => { if (is3D() !== (el.dataset.renderer === '3d')) toggleGlobe3d(); }));
  $('basemap-row').addEventListener('click', () => setBasemap(currentBasemap === 'viirs' ? 'carto' : 'viirs'));
  $('aircraft-mode').addEventListener('change', e => setAircraftMode(Number(e.target.value)));
  $('fire-mode').addEventListener('change', e => setFireMode(Number(e.target.value)));
  $('strike-window').addEventListener('change', e => setStrikeWindow(e.target.value));
  $('globe3d-map').addEventListener('change', () => globe3dPush());
  $('globe3d-style').addEventListener('change', () => { if (!is3D()) toggleGlobe3d(); globe3dPush(); });
  $('globe-density').addEventListener('change', e => { density = e.target.value; if (!is3D()) toggleGlobe3d(); sync(); });
  $('globe-sites').addEventListener('click', () => { globeSites = !globeSites; if (!is3D()) toggleGlobe3d(); sync(); });
  $('site-finder').addEventListener('toggle', e => { if (e.target.open) renderAssetList($('asset-search').value); });
  $('install-app').addEventListener('click', () => { if (_deferredInstall) pwaInstall(); else notice('Open your browser menu and choose Install or Add to Home Screen.'); });

  if (!saved) { Object.assign(activeState, defaults); fireMode = 0; }
  else {
    for (const k of Object.keys(activeState)) if (typeof saved.activeState?.[k] === 'boolean') activeState[k] = saved.activeState[k];
    if ([0,1,2,3].includes(saved.aircraftMode)) aircraftMode = saved.aircraftMode;
    if ([0,1,2,3,4].includes(saved.fireMode)) fireMode = saved.fireMode;
  }
  if (saved?.version === 2) {
    density = ['off','sparse','balanced'].includes(saved.density) ? saved.density : 'sparse'; globeSites = !!saved.globeSites;
    for (const name of Object.keys(extras)) extras[name] = saved.extras?.[name] === true;
    if ([24,48,168].includes(saved.strikeWindow)) { window._strikeWindowHours = saved.strikeWindow; localStorage.setItem('strikeWindow', saved.strikeWindow); }
    if (BRIEF_FONT_STEPS.includes(saved.briefFontPct)) { briefFontPct = saved.briefFontPct; applyBriefFont(); }
    feedTimeHours = [1,2,6,24,48].includes(saved.feedTimeHours) ? saved.feedTimeHours : 2;
    feedActiveCats = new Set((saved.feedCats || []).filter(k => k in SIDE_LABELS)); $('feed-search').value = saved.feedSearch || ''; feedQuery = feedNorm(saved.feedSearch || '');
    $('globe3d-map').value = ['esri-imagery','osm'].includes(saved.globeMap) ? saved.globeMap : 'esri-imagery';
    $('globe3d-style').value = [...$('globe3d-style').options].some(o => o.value === saved.globeStyle) ? saved.globeStyle : 'normal';
    if (saved.currentBasemap === 'viirs') originals.setBasemap('viirs');
    if (saved.renderer === '2d' && is3D()) toggleGlobe3d();
    if (saved.selectedEventZone) { lockEventZone(saved.selectedEventZone.lat, saved.selectedEventZone.lon, saved.selectedEventZone.label); if (saved.selectedEventZone.newsEvent && selectedEventZone) selectedEventZone.newsEvent = saved.selectedEventZone.newsEvent; }
  }
  applyLayers(activeState); refreshLegend(); startReadyTimer();
  window.MagenSettingsAudit = {legacyOnly:[...legacyOnly], countries:countryNames, newsMatches, get density() { return density; }, get lastAck() { return lastAck; }, is3D};
})();
