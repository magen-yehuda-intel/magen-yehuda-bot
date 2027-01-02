/* Pure, shared news-pin model. Full news payloads stay in the host, never in the globe. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MagenNewsPins=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function placeName(e){return String(e?.loc||e?.location||'').trim();}
  // The feed stores 32.0,50.0 with no name when it found no place. That is not a location.
  function located(e){return Number.isFinite(e?.lat)&&Number.isFinite(e?.lon)&&Math.abs(e.lat)<=90&&Math.abs(e.lon)<=180&&!!placeName(e);}
  function pinId(e){return located(e)?'magen-news:'+String(e.lat)+':'+String(e.lon):null;}
  function storyKey(e){return JSON.stringify([e.src||e.source||'',e.ts||e.timestamp||0,e.link||'',e.text||'']);}
  function groupEvents(events){
    const groups=new Map();
    [...(events||[])].filter(located).sort((a,b)=>(b.ts||b.timestamp||0)-(a.ts||a.timestamp||0)).forEach(e=>{
      const clientId=pinId(e);let g=groups.get(clientId);
      if(!g){g={clientId,lat:e.lat,lon:e.lon,label:placeName(e),events:[],keys:new Set()};groups.set(clientId,g);}
      const key=storyKey(e);if(!g.keys.has(key)){g.events.push(e);g.keys.add(key);}
    });
    return [...groups.values()].map(({keys,...g})=>g);
  }
  function countLabel(name,n){return name.slice(0,40)+(n>1?' · '+n:'');}
  // freshAfter: a place whose newest report is later than this gets a moving ping.
  function createPins(events,{labels=true,maxPins=12,freshAfter=Infinity}={}){
    return groupEvents(events).slice(0,maxPins).map(g=>({type:'pin',clientId:g.clientId,latitude:g.lat,longitude:g.lon,color:'amber',label:labels?countLabel(g.label,g.events.length):'',
      ...((g.events[0].ts||g.events[0].timestamp||0)>freshAfter?{effect:'ping'}:{})}));
  }
  function validNewsLink(value){try{const u=new URL(String(value));return ['https:','http:'].includes(u.protocol)?u.href:null;}catch(_){return null;}}
  return {countLabel,placeName,located,pinId,storyKey,groupEvents,createPins,validNewsLink};
});
