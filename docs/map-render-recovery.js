/* Renderer failures must not strand the host inside Cesium's stopped-render dialog. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const switchRenderer = toggleGlobe3d;
  let failed = false;
  function banner() {
    let el=$('globe-render-failure');if(el)return el;
    el=make('div');el.id='globe-render-failure';el.setAttribute('role','alert');
    const retry=make('button','btn','Try 3D again'),dismiss=make('button','btn','Stay on 2D'),row=make('div','row');
    retry.type=dismiss.type='button';retry.onclick=()=>toggleGlobe3d();dismiss.onclick=()=>{el.hidden=true;};
    row.append(retry,dismiss);el.append(make('div','','The 3D map stopped working. You are on the 2D map.'),row);
    $('stage').append(el);return el;
  }
  function fail(error, details) {
    const old=$('globe3d');
    const diagnostics={};
    for(const key of ['contextLost','drawingBufferWidth','drawingBufferHeight','canvasWidth','canvasHeight','devicePixelRatio','event']){
      const value=details?.[key];if(typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value))||typeof value==='string')diagnostics[key]=typeof value==='string'?value.slice(0,100):value;
    }
    window._lastGlobeRenderError={error:String(error || 'Unknown 3D rendering error').slice(0,4000),diagnostics,at:new Date().toISOString()};
    window.MagenNewsBubbles?.close();
    globe3dReady=false;
    if(!old.hidden)switchRenderer();
    // Destroy the failed browsing context instead of showing the same dead renderer on retry.
    const next=document.createElement('iframe');next.id='globe3d';next.title='3D map';next.hidden=true;next.setAttribute('allow','fullscreen');old.replaceWith(next);
    failed=true;
    $('globe3d-toggle-label').textContent='Try 3D again';
    map.invalidateSize();banner().hidden=false;
  }
  window.toggleGlobe3d = () => {
    if(failed){globe3dReady=false;failed=false;}
    switchRenderer();
  };
  window.addEventListener('message',ev=>{
    const f=$('globe3d');
    if(ev.origin!==GLOBE3D_ORIGIN||ev.source!==f.contentWindow||!ev.data)return;
    if(ev.data.type==='gev:render-error')fail(ev.data.error,ev.data.diagnostics);
    if(ev.data.type==='gev:view-applied'&&ev.data.ok&&!f.hidden){const el=$('globe-render-failure');if(el)el.hidden=true;}
  });
  window.MagenMapRecovery={get failed(){return failed;}};
})();
